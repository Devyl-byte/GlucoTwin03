"""Matched meal forecast errors on Duke BIG IDEAs v1.1.3, aggregate output only."""
import csv
import json
import math
from bisect import bisect_left, bisect_right
from collections import defaultdict, Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from statistics import mean
from .paired_errors import patient_interval
from .benchmark_twin import TwinRequest, calculate, HORIZONS, VERSION
from .fetch_big_ideas import DEST

MIN = timedelta(minutes=1)


def stamp(value):
    return datetime.fromisoformat(value.strip()).replace(tzinfo=timezone.utc)


def load_patient(folder):
    glucose, foods = defaultdict(set), defaultdict(list)
    with (folder / f"Dexcom_{folder.name}.csv").open(encoding="utf-8-sig") as stream:
        for row in csv.DictReader(stream):
            if row["Event Type"] != "EGV":
                continue
            at = stamp(row["Timestamp (YYYY-MM-DDThh:mm:ss)"])
            try:
                glucose[at].add(float(row["Glucose Value (mg/dL)"]))
            except ValueError:
                glucose[at].add(math.nan)
    with (folder / f"Food_Log_{folder.name}.csv").open(encoding="utf-8-sig") as stream:
        for row in csv.DictReader(stream):
            if not row["time_begin"].strip():
                continue
            at = stamp(row["time_begin"])
            try:
                value = float(row["total_carb"])
            except ValueError:
                value = math.nan
            foods[at].append(value)
    return glucose, foods


def benchmark():
    pairs = {h: [] for h in HORIZONS}
    counts = Counter()
    for num in range(1, 17):
        if num == 3:  # Headerless food file has no verifiable total_carb field.
            counts["excludedHeaderlessFoodLogs"] += 1
            continue
        glucose, meals = load_patient(DEST / f"{num:03}")
        ticks, origins = sorted(glucose), sorted(meals)
        def reading(i):
            if not 0 <= i < len(ticks):
                return None
            values = glucose[ticks[i]]
            if len(values) == 1 and 40 <= (v := next(iter(values))) <= 400:
                return v
            return None
        for idx, origin in enumerate(origins):
            counts["candidateMeals"] += 1
            grams = sum(meals[origin])
            if not 0 < grams <= 200 or any(x < 0 for x in meals[origin]):
                continue
            if idx + 1 < len(origins) and origins[idx+1] <= origin+120*MIN:
                continue
            history = []
            for offset in range(-120, 1, 5):
                at = origin + offset*MIN
                i = bisect_right(ticks, at)-1
                value = reading(i)
                if value is not None and at-ticks[i] < 5*MIN:
                    history.append(dict(observedAt=at, glucoseMgDl=value))
            if len(history) < 6 or history[-1]["observedAt"] != origin:
                continue
            request = TwinRequest(patientId="RESEARCH", origin=origin, readings=history,
                                  referenceGlucose=110, hba1c=7, scenario=dict(carbsGrams=grams, slowFraction=.5))
            result = calculate(request)
            if result["status"] != "available":
                continue
            counts["issued"] += 1
            for point in result["horizons"]:
                h = point["minutes"]
                target = origin+h*MIN
                pos = bisect_left(ticks,target)
                candidates = [i for i in (pos-1,pos) if 0 <= i < len(ticks)]
                i = min(candidates,key=lambda i:abs(ticks[i]-target))
                actual = reading(i)
                if actual is not None and abs(ticks[i]-target) <= 2.5*MIN:
                    pairs[h].append((num,abs(result["measured"]-actual),abs(point["baseline"]-actual),abs(point["scenario"]-actual)))
    rows = []
    for h, values in pairs.items():
        if not values:
            raise ValueError(f"No matched outcomes at {h} minutes")
        rows.append(dict(minutes=h, matched=len(values), patients=len({p[0] for p in values}),
                         persistenceMae=mean(p[1] for p in values), cgmOnlyMae=mean(p[2] for p in values),
                         mealAwareMae=mean(p[3] for p in values), pairedDifference95=patient_interval(values)))
    return dict(source="BIG IDEAs Lab v1.1.3", sourceUrl="https://physionet.org/content/big-ideas-glycemic-wearable/1.1.3/",
                modelVersion=VERSION, **counts, horizons=rows)


if __name__ == "__main__":
    dest = Path("frontend/dashboard/src/site/benchmark-big-ideas.json")
    dest.write_text(json.dumps(benchmark(), indent=2, allow_nan=False)+"\n", encoding="utf8")
