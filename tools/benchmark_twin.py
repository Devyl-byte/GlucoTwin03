"""Replay short-history meal forecasts and compare matched exact CGM horizons."""

import argparse
import csv
import json
import math
import sys
from bisect import bisect_right
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from pathlib import Path
from statistics import mean

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "ml-service"))
from app.twin_engine import VERSION, TwinRequest, calculate


HORIZONS = (30, 60, 120)
LOOKBACK = timedelta(hours=2)
SHANGHAI_TIME = timezone(timedelta(hours=8))
SHANGHAI_SOURCE = "ShanghaiT2DM v5 (HappyHealth processed tables, seed 42 test split)"
SHANGHAI_URL = "https://figshare.com/articles/dataset/Diabetes_Datasets/20425518/5"


@dataclass(frozen=True)
class Meal:
    meal_id: str
    at: datetime
    usable_log: bool = True
    carbs: float | None = None
    description: str = ""


@dataclass
class Recording:
    patient: str
    readings: dict[datetime, set[float]]
    meals: list[Meal]


def csv_rows(path, required):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        if not set(required).issubset(reader.fieldnames or []):
            raise ValueError(f"{path.name} is missing required columns")
        yield from reader


def shanghai_time(value):
    stamp = datetime.fromisoformat(value)
    return (stamp if stamp.tzinfo else stamp.replace(tzinfo=SHANGHAI_TIME)).astimezone(timezone.utc)


def load_shanghai(folder, carb_file):
    splits = {}
    for row in csv_rows(folder / "patient_splits.csv", ("patient_id", "split", "split_seed")):
        patient, split = row["patient_id"], row["split"]
        if patient in splits or split not in {"train", "validation", "test"} or row["split_seed"] != "42":
            raise ValueError("Invalid or repeated patient assignment in the seed-42 split")
        splits[patient] = split
    if Counter(splits.values()) != {"train": 70, "validation": 15, "test": 15}:
        raise ValueError("Expected the original 70/15/15 ShanghaiT2DM patient split")

    carbs = {}
    if carb_file:
        for row in csv_rows(carb_file, ("recording_id", "meal_id", "carbs_grams")):
            key = (row["recording_id"], row["meal_id"])
            value = float(row["carbs_grams"])
            if key in carbs or not 0 <= value <= 200:
                raise ValueError("Carb records must be unique and between 0 and 200 grams")
            carbs[key] = value

    recordings = {}

    def test_recording(row):
        patient, recording_id = row["patient_id"], row["recording_id"]
        split = splits.get(patient)
        if split is None or row["split"] != split:
            raise ValueError("A source row disagrees with the patient split manifest")
        if split != "test":
            return None
        if recording_id not in recordings:
            recordings[recording_id] = Recording(patient, defaultdict(set), [])
        record = recordings[recording_id]
        if record.patient != patient:
            raise ValueError("A recording contains more than one patient")
        return record

    keys = ("patient_id", "recording_id", "split")
    for row in csv_rows(folder / "glucose_readings.csv", (*keys, "timestamp", "glucose_mg_dl")):
        record = test_recording(row)
        if record is not None:
            value = float(row["glucose_mg_dl"])
            if math.isfinite(value) and value > 0:
                record.readings[shanghai_time(row["timestamp"])].add(value)

    seen = set()
    for row in csv_rows(folder / "meal_events.csv", (*keys, "meal_id", "timestamp", "meal_text_available")):
        record = test_recording(row)
        key = (row["recording_id"], row["meal_id"])
        if key in seen:
            raise ValueError("Duplicate source meal key")
        seen.add(key)
        if record is not None:
            record.meals.append(Meal(row["meal_id"], shanghai_time(row["timestamp"]),
                                     row["meal_text_available"] == "True", carbs.get(key)))
    if carbs.keys() - seen:
        raise ValueError("Some carbohydrate entries do not match a source meal")
    return list(recordings.values())


def synthetic_recordings():
    # Observations are authored independently of the model. The last case has
    # intentionally missing and conflicting follow-up samples.
    examples = [
        ("Rice lunch", 42, 120, [175, 200, 150]),
        ("Sandwich lunch", 34, 124, [170, 185, 142]),
        ("Bean bowl", 28, 128, [141, 151, 138]),
        ("Pasta dinner", 65, 135, [148, 145, 138]),
        ("Oat breakfast", 30, 115, [146, 181, 158]),
        ("Vegetable wrap", 38, 122, [151, None, (145, 151)]),
    ]
    records = []
    for number, (description, carbs, baseline, later) in enumerate(examples, 1):
        at = datetime(2026, 10, number, 12, tzinfo=timezone.utc)
        readings = {at + timedelta(minutes=minute): {baseline + offset} for minute, offset in zip(
            range(-120, 1, 15), (-8, -6, -5, -6, -4, -2, -3, -1, 0))}
        for minutes, value in zip(HORIZONS, later):
            if value is not None:
                readings[at + timedelta(minutes=minutes)] = set(value if isinstance(value, tuple) else (value,))
        records.append(Recording(f"BENCH-{number:02}", readings, [
            Meal(f"synthetic-{number}", at, carbs=carbs, description=description)
        ]))
    return records


def forecast_request(record, meal, cgm_only):
    start = meal.at - LOOKBACK
    readings = []
    for stamp in sorted(record.readings):
        if not start <= stamp <= meal.at or (meal.at - stamp).total_seconds() % 300:
            continue
        values = record.readings[stamp]
        if len(values) == 1:
            value = next(iter(values))
            if 40 <= value <= 500:
                readings.append(dict(observedAt=stamp, glucoseMgDl=value))
    context = []
    if not cgm_only:
        meal_counts = Counter(previous.at for previous in record.meals)
        context = [dict(observedAt=previous.at, carbsGrams=previous.carbs) for previous in record.meals
                   if start <= previous.at < meal.at and previous.carbs is not None
                   and meal_counts[previous.at] == 1
                   and (meal.at - previous.at).total_seconds() % 300 == 0]
    return TwinRequest(patientId=record.patient, origin=meal.at, referenceGlucose=110, hba1c=7,
                       readings=readings, context=context,
                       scenario=dict(carbsGrams=0 if cgm_only else meal.carbs, slowFraction=0.5))


def compare_horizons(readings, origin, forecast):
    comparison = []
    for horizon in HORIZONS:
        values = readings.get(origin + timedelta(minutes=horizon), set())
        status = "matched" if len(values) == 1 else "conflicting" if values else "missing"
        actual = next(iter(values)) if status == "matched" else None
        predicted = next(point["scenario"] for point in forecast["horizons"] if point["minutes"] == horizon)
        persistence = forecast["measured"]
        comparison.append(dict(minutes=horizon, status=status, observed=actual, twin=predicted,
                               persistence=persistence, twinError=abs(predicted - actual) if actual is not None else None,
                               persistenceError=abs(persistence - actual) if actual is not None else None))
    return comparison


def run_benchmark(records, *, synthetic, cgm_only=False):
    """Return aggregate statistics and, for synthetic runs, inspectable saved examples."""
    skipped = Counter()
    counts = Counter()
    by_horizon = {horizon: [] for horizon in HORIZONS}
    examples = []
    patients = set()
    for record in records:
        meal_times = sorted(m.at for m in record.meals)
        duplicates = Counter(meal_times)
        for meal in sorted(record.meals, key=lambda m: (m.at, m.meal_id)):
            counts["candidates"] += 1
            next_index = bisect_right(meal_times, meal.at)
            next_meal = meal_times[next_index] if next_index < len(meal_times) else None
            if not meal.usable_log:
                skipped["missingMealDescription"] += 1
                continue
            if duplicates[meal.at] > 1 or (next_meal and next_meal <= meal.at + LOOKBACK):
                skipped["overlappingMeal"] += 1
                continue
            if meal.carbs is None and not cgm_only:
                skipped["missingCarbohydrates"] += 1
                continue
            request = forecast_request(record, meal, cgm_only)
            if not request.readings or request.readings[-1].observedAt != meal.at:
                skipped["missingOrUnusableBaseline"] += 1
                continue
            forecast = calculate(request)
            if forecast["status"] != "available":
                skipped["insufficientHistory"] += 1
                continue
            counts["forecasts"] += 1
            matched = compare_horizons(record.readings, meal.at, forecast)
            if any(pair["status"] == "matched" for pair in matched):
                counts["mealsWithPairs"] += 1
                patients.add(record.patient)
            for pair in matched:
                by_horizon[pair["minutes"]].append(pair)
            if synthetic and all(pair["status"] == "matched" for pair in matched):
                examples.append(dict(
                    mealId=meal.meal_id, description=meal.description,
                    input=request.model_dump(mode="json"), result=forecast, comparison=matched,
                    errorDifference=mean(p["twinError"] - p["persistenceError"] for p in matched),
                ))

    horizons = []
    for horizon, rows in by_horizon.items():
        paired = [row for row in rows if row["status"] == "matched"]
        horizons.append(dict(
            minutes=horizon, matched=len(paired),
            missing=sum(row["status"] == "missing" for row in rows),
            conflicting=sum(row["status"] == "conflicting" for row in rows),
            twinMae=mean(row["twinError"] for row in paired) if paired else None,
            persistenceMae=mean(row["persistenceError"] for row in paired) if paired else None,
        ))
    examples.sort(key=lambda example: (example["errorDifference"], example["mealId"]))
    cases = []
    if examples and examples[0]["errorDifference"] < 0:
        cases.append(dict(kind="beat-baseline", **examples[0]))
    if examples and examples[-1]["errorDifference"] > 0:
        cases.append(dict(kind="missed-baseline", **examples[-1]))
    return dict(
        source="Authored synthetic fixtures" if synthetic else SHANGHAI_SOURCE,
        sourceUrl=None if synthetic else SHANGHAI_URL,
        synthetic=synthetic, mode="cgm-only" if cgm_only else "meal-aware",
        modelVersion=VERSION, historyMinutes=120, referenceGlucose=110, hba1c=7,
        candidates=counts["candidates"], forecasts=counts["forecasts"],
        testPatients=len({record.patient for record in records}), patientsWithPairs=len(patients),
        mealsWithPairs=counts["mealsWithPairs"], exclusions=dict(sorted(skipped.items())),
        horizons=horizons, cases=cases,
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--synthetic", action="store_true")
    source.add_argument("--shanghai", type=Path, help="Folder containing the HappyHealth processed CSVs")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--meal-carbs", type=Path, help="Optional verified recording_id,meal_id,carbs_grams CSV")
    mode.add_argument("--cgm-only", action="store_true", help="Omit meal input explicitly")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if args.synthetic and (args.meal_carbs or args.cgm_only):
        parser.error("Synthetic fixtures use their authored carbohydrate values")
    try:
        records = synthetic_recordings() if args.synthetic else load_shanghai(args.shanghai, args.meal_carbs)
        report = run_benchmark(records, synthetic=args.synthetic, cgm_only=args.cgm_only)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    except (OSError, ValueError) as error:
        parser.exit(1, f"Benchmark failed ({type(error).__name__}). Check file paths, columns, and input values.\n")
    print(json.dumps({key: value for key, value in report.items() if key != "cases"}, indent=2))


if __name__ == "__main__":
    main()
