"""Synthetic-only acceptance check; run against an isolated demo Compose volume."""
import argparse
import json
import math
from datetime import datetime, timedelta
from pathlib import Path
from urllib.request import Request, urlopen
from uuid import uuid4

parser = argparse.ArgumentParser()
parser.add_argument('--api', default='http://localhost:8080/api')
parser.add_argument('--output', default='tmp/meal-chain-acceptance.json')
parser.add_argument('--verify', action='store_true')
parser.add_argument('--unavailable', action='store_true')
parser.add_argument('--recovery', action='store_true')
args = parser.parse_args()

def call(path, data=None):
    request = Request(args.api + path, data=None if data is None else json.dumps(data).encode(),
                      headers={'Content-Type': 'application/json'})
    with urlopen(request, timeout=85) as response:
        return json.load(response)

path = Path(args.output)
if args.verify or args.unavailable or args.recovery:
    proof = json.loads(path.read_text(encoding='utf-8'))
    forecast = proof['forecast']
    endpoint = '/patients/DEMO-001/twin/forecasts'
    if args.unavailable:
        before = call(endpoint)
        result = call(endpoint, proof['request'])
        assert result['status'] == 'unavailable', result
        assert call(endpoint) == before, 'Failure changed stored forecasts'
        proof['dependencyFailureVerified'] = True
    elif args.recovery:
        recovered = call(endpoint, proof['request'])
        assert recovered['result']['status'] == 'available', recovered
        assert recovered['mealId'] == proof['meal']['mealId']
        assert recovered['prospective'] is False, 'Existing follow-up must mark a rerun retrospective'
        proof['dependencyRecoveryVerified'] = True
    else:
        assert call(endpoint + '/' + forecast['forecastId']) == forecast, 'Frozen forecast changed'
        meals = call('/patients/DEMO-001/twin/meals')
        assert next(m for m in meals if m['mealId'] == proof['meal']['mealId']) == proof['meal']
        comparison = call(endpoint + '/' + forecast['forecastId'] + '/comparison')
        assert comparison['evaluatedPairs'] == 2
        assert math.isclose(comparison['mae'], proof['comparison']['mae'], rel_tol=1e-10)
        proof['persistenceVerified'] = True
    path.write_text(json.dumps(proof, indent=2), encoding='utf-8')
    print('PASS:', 'dependency failure preserved records' if args.unavailable else 'real model recovered; rerun correctly marked retrospective' if args.recovery else 'meal, frozen forecast and comparison survived recreation')
else:
    for patient in ('DEMO-001', 'DEMO-002'):
        result = call(f'/patients/{patient}/refresh', {})
        assert result['status'] == 'available', result
    patient = call('/patients/DEMO-001')
    origin = patient['currentMeal']['baselineAt']
    simulation = call('/patients/DEMO-001/meal-simulations', {
        'description': 'Synthetic acceptance lunch', 'categories': ['rice', 'vegetable'],
        'portionGrams': 200, 'minutesSincePreviousMeal': 240})
    assert simulation['prediction']['status'] == 'available'
    meal_input = dict(requestId=str(uuid4()), description=simulation['meal']['description'],
                      observedAt=origin, carbsGrams=45, slowFraction=.5, kind='recorded',
                      sourceSimulationId=simulation['simulationId'])
    meal = call('/patients/DEMO-001/twin/meals', meal_input)
    assert call('/patients/DEMO-001/twin/meals', meal_input) == meal
    request = dict(origin=origin, mealId=meal['mealId'],
                   scenario=dict(carbsGrams=45, slowFraction=.5, walkMinutes=0))
    forecast = call('/patients/DEMO-001/twin/forecasts', request)
    assert forecast['result']['status'] == 'available', forecast
    assert forecast['mealId'] == meal['mealId'] and forecast['prospective']
    assert all(datetime.fromisoformat(r['observedAt'].replace('Z', '+00:00')) <= datetime.fromisoformat(origin.replace('Z', '+00:00')) for r in forecast['input']['readings'])
    endpoint = '/patients/DEMO-001/twin/forecasts/' + forecast['forecastId']
    assert call(endpoint + '/comparison')['evaluatedPairs'] == 0
    for minutes, glucose in ((30, 190), (120, 155)):
        observed = datetime.fromisoformat(origin.replace('Z', '+00:00')) + timedelta(minutes=minutes)
        call('/cgm/events', dict(patientId='DEMO-001', eventId='meal-acceptance-' + str(uuid4()),
                                observedAt=observed.isoformat(), glucoseMgDl=glucose,
                                source='synthetic-meal-acceptance'))
    comparison = call(endpoint + '/comparison')
    assert comparison['evaluatedPairs'] == 2
    assert comparison['horizons'][1]['status'] == 'missing'
    expected = (abs(forecast['result']['curve'][5]['scenario'] - 190)
                + abs(forecast['result']['curve'][23]['scenario'] - 155)) / 2
    assert math.isclose(comparison['mae'], expected, rel_tol=1e-10)
    assert call(endpoint) == forecast
    proof = dict(meal=meal, request=request, forecast=forecast, comparison=comparison,
                 classifierPatients=['DEMO-001', 'DEMO-002'], persistenceVerified=False,
                 dependencyFailureVerified=False)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(proof, indent=2), encoding='utf-8')
    print('PASS: both classifiers, meal identity, retry deduplication, real twin, exact follow-up and immutable snapshot')
