"""Replay a fictional week with a frozen four-day fit and two matched comparators."""
from pathlib import Path
from datetime import datetime, timedelta, timezone
import json
import numpy as np
from .benchmark_twin import TwinRequest, VERSION
from app.twin_engine import grid, fit_parameters
from app.upstream import model as M

START = datetime(2026,10,26,tzinfo=timezone.utc)
CUTOFF = 4*288
REFERENCE = 130.


def make_week():
    rng = np.random.default_rng(73)
    state = np.array([REFERENCE,0,0,0,0,0])
    meals, readings = {}, []
    for i in range(7*288):
        readings.append(round(float(state[0]+rng.normal(0,2)),1))
        if i%288 in (96,156,228):
            grams = int(rng.integers(25,76))
            meals[i] = grams
            state[2] += grams*.5
            state[4] += grams*.5
        state = M.step(state,(.00065,.021,.049),REFERENCE)
    return readings, meals


def time_at(i):
    return START + timedelta(minutes=5*i)


def replay():
    observations, meals = make_week()
    training = TwinRequest(patientId="WEEK-001",referenceGlucose=REFERENCE,origin=time_at(CUTOFF-1),
        readings=[dict(observedAt=time_at(i),glucoseMgDl=v) for i,v in enumerate(observations[:CUTOFF])],
        context=[dict(observedAt=time_at(i),carbsGrams=g) for i,g in meals.items() if i<CUTOFF])
    prefix,_ = grid(training)
    mu,sd = M.prior_for(prefix["static"])
    fitted,_,ok = fit_parameters(prefix,CUTOFF,REFERENCE,mu,sd)
    if not ok:
        raise ValueError("Four-day calibration failed")
    prior = np.exp(mu)
    filters = [M.UKF(theta,REFERENCE,observations[0]) for theta in (prior,fitted)]
    cases = []
    for i, measured in enumerate(observations):
        if i:
            for ukf in filters:
                ukf.predict(0.)
                ukf.update(measured)
        if i not in meals:
            continue
        for ukf in filters:
            ukf.meal(meals[i],.5)
        if i<CUTOFF:
            continue
        curves = [M.rollout(ukf.x,ukf.th,REFERENCE) for ukf in filters]
        cases.append(dict(day=i//288+1,time=time_at(i).isoformat(),grams=meals[i],baseline=measured,
            horizons=[dict(minutes=h*5,last=measured,prior=float(curves[0][h-1]),personal=float(curves[1][h-1]),
                           observed=observations[i+h]) for h in M.H]))
    return dict(patient="WEEK-001",model=VERSION,cutoff=time_at(CUTOFF).isoformat(),trainingMeals=len(training.context),
        readings=len(observations),prior=prior.tolist(),fitted=fitted.tolist(),meals=cases,
        mae=[dict(minutes=h*5,**{k:float(np.mean([abs(c["horizons"][j][k]-c["horizons"][j]["observed"]) for c in cases]))
              for k in ("last","prior","personal")}) for j,h in enumerate(M.H)])


if __name__ == "__main__":
    readings, meals = make_week()
    week = dict(schemaVersion="1.0", provenance=dict(synthetic=True,containsRealPatientData=False),
                patient=dict(patientId="WEEK-001",displayName="Synthetic week patient",ageYears=50,sex="female",
                             bmiKgM2=26,diabetesDurationYears=4,hba1cPercent=7,fastingPlasmaGlucoseMgDl=REFERENCE,
                             diagnoses=["Type 2 diabetes mellitus"],medications=[]),
                currentMeal=dict(description="Synthetic breakfast",minutesSincePreviousMeal=780,
                                 baselineAt=time_at(CUTOFF+96).isoformat()),
                start=START.isoformat(), glucose=readings,
                meals=[dict(at=time_at(i).isoformat(), grams=g, description=("Synthetic breakfast", "Synthetic lunch", "Synthetic dinner")[j%3])
                       for j,(i,g) in enumerate(meals.items())])
    Path("backend/fusion-api/src/main/resources/patient-week.json").write_text(json.dumps(week,separators=(",",":"))+"\n",encoding="utf8")
    Path("frontend/dashboard/src/workflow/patient-week.json").write_text(json.dumps(replay(),indent=2)+"\n",encoding="utf8")
