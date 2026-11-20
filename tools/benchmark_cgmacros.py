"""Three-way meal forecast replay on the official CGMacros v1.0.0 archive."""

import argparse
import csv
import hashlib
import io
import json
import math
from bisect import bisect_right
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path, PurePosixPath
from statistics import mean
from zipfile import BadZipFile, ZipFile

from .paired_errors import patient_interval
from .benchmark_twin import HORIZONS, LOOKBACK, VERSION, TwinRequest, calculate


SOURCE_URL = "https://physionet.org/content/cgmacros/1.0.0/"
ARCHIVE_SHA256 = "05c8b0e6f1a2757050aced55ce4bf6ab2ac9b30f2fd8ca193056812d9c621d4d"
MINUTE = timedelta(minutes=1)
MAX_AGE = timedelta(minutes=15)


def rows(archive, member, required):
    with archive.open(member) as data, io.TextIOWrapper(data, encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream)
        reader.fieldnames = [field.strip() for field in reader.fieldnames or []]
        if any(reader.fieldnames.count(field) != 1 for field in required):
            raise ValueError("Unexpected CGMacros columns")
        yield from reader


def load_recording(archive, member):
    readings, meals = {}, {}
    for row in rows(archive, member, ("Timestamp", "Dexcom GL", "Meal Type", "Carbs")):
        stamp = datetime.fromisoformat(row["Timestamp"]).replace(tzinfo=timezone.utc)
        cell = row["Dexcom GL"].strip()
        if cell:
            value = float(cell)
            if math.isfinite(value) and 40 <= value <= 400:
                readings.setdefault(stamp, set()).add(value)
        if row["Meal Type"].strip():
            carb = row["Carbs"].strip()
            meals.setdefault(stamp, []).append(float(carb) if carb else None)
    return readings, meals


def unique_reading(readings, stamp):
    values = readings.get(stamp, ())
    return next(iter(values)) if len(values) == 1 else None


def confirmed_breakpoints(readings):
    """Find conservative, integer Dexcom knots in the rounded interpolated series."""
    knots = []
    for stamp in sorted(readings):
        left = unique_reading(readings, stamp - MINUTE)
        center = unique_reading(readings, stamp)
        right = unique_reading(readings, stamp + MINUTE)
        # The maximum second difference from rounding a straight line to one
        # decimal place is 0.2 mg/dL.
        if None not in (left, center, right) and center.is_integer() and abs(left - 2 * center + right) > 0.200001:
            knots.append((stamp, center))
    return knots


def sealed_readings(knots):
    # Use a knot only after the next detected knot and its right neighbor.
    # This keeps both boundaries of the following interpolation span in the
    # available prefix and avoids using the unpublished native tick schedule.
    return [(following_at + MINUTE, at, value)
            for (at, value), (following_at, _) in zip(knots, knots[1:])]


def prepare_history(ready, timeline, origin):
    inputs, distinct = [], set()
    start = origin - LOOKBACK
    for offset in range(0, 121, 5):
        stamp = start + timedelta(minutes=offset)
        index = bisect_right(timeline, stamp) - 1
        if index < 0:
            continue
        _, source_at, value = ready[index]
        if source_at < start or stamp - source_at > MAX_AGE:
            continue
        distinct.add(source_at)
        inputs.append(dict(observedAt=stamp, glucoseMgDl=value))
    return inputs, len(distinct)


def add_forecasts(participant, readings, meals, counts, skipped, pairs, patients):
    knots = confirmed_breakpoints(readings)
    native_times = {at for at, _ in knots}
    ready = sealed_readings(knots)
    timeline = [available_at for available_at, _, _ in ready]
    times = sorted(meals)
    for index, at in enumerate(times):
        entries = meals[at]
        counts["candidates"] += 1
        if len(entries) != 1 or (index + 1 < len(times) and times[index + 1] <= at + LOOKBACK):
            skipped["overlappingMeal"] += 1
            continue
        carb = entries[0]
        if carb is None or not 0 <= carb <= 200:
            skipped["missingOrInvalidCarbohydrates"] += 1
            continue
        history, distinct = prepare_history(ready, timeline, at)
        if not history or history[-1]["observedAt"] != at:
            skipped["noRecentConfirmedBaseline"] += 1
            continue
        if distinct < 6:
            skipped["insufficientConfirmedHistory"] += 1
            continue
        request = TwinRequest(patientId=f"CGMACROS-{participant:03}", origin=at, referenceGlucose=110, hba1c=7,
                              readings=history, scenario=dict(carbsGrams=carb, slowFraction=0.5))
        forecast = calculate(request)
        if forecast["status"] != "available":
            skipped["insufficientConfirmedHistory"] += 1
            continue
        counts["forecasts"] += 1
        matched = False
        for point in forecast["horizons"]:
            horizon = point["minutes"]
            target_at = at + timedelta(minutes=horizon)
            target = unique_reading(readings, target_at)
            if target is None:
                if readings.get(target_at):
                    counts[f"conflicting{horizon}"] += 1
                else:
                    counts[f"missing{horizon}"] += 1
                continue
            matched = True
            pairs[horizon].append((
                abs(forecast["measured"] - target),
                abs(point["baseline"] - target),
                abs(point["scenario"] - target),
                target_at in native_times, participant,
            ))
        if matched:
            counts["mealsWithPairs"] += 1
            patients.add(participant)


def error_summary(pairs):
    return dict(
        matched=len(pairs),
        persistenceMae=mean(pair[0] for pair in pairs) if pairs else None,
        cgmOnlyMae=mean(pair[1] for pair in pairs) if pairs else None,
        mealAwareMae=mean(pair[2] for pair in pairs) if pairs else None,
    )


def run_archive(path):
    with path.open("rb") as data:
        if hashlib.file_digest(data, "sha256").hexdigest() != ARCHIVE_SHA256:
            raise ValueError("CGMacros archive failed the pinned SHA-256 check")
    counts, skipped = Counter(), Counter()
    pairs = {h: [] for h in HORIZONS}
    patients = set()
    with ZipFile(path) as archive:
        members = {}
        for info in archive.infolist():
            name = PurePosixPath(info.filename).name
            if name != "bio.csv" and not (name.startswith("CGMacros-") and name.endswith(".csv")):
                continue
            if name in members:
                raise ValueError("Duplicate tabular archive member")
            members[name] = info
        selected = {int(row["subject"]) for row in rows(archive, members["bio.csv"], ("subject", "A1c PDL (Lab)"))
                    if float(row["A1c PDL (Lab)"]) > 6.4}
        if len(selected) != 14:
            raise ValueError("Expected the 14-person study-defined type 2 diabetes group")
        for patient in sorted(selected):
            readings, meals = load_recording(archive, members[f"CGMacros-{patient:03d}.csv"])
            add_forecasts(patient, readings, meals, counts, skipped, pairs, patients)
    horizons = [dict(minutes=h, missing=counts[f"missing{h}"], conflicting=counts[f"conflicting{h}"],
                     **error_summary(pairs[h]), pairedDifference95=patient_interval([(p[4], *p[:3]) for p in pairs[h]]),
                     breakpointTargets=error_summary([p for p in pairs[h] if p[3]]))
                for h in HORIZONS]
    return dict(source="CGMacros v1.0.0", sourceUrl=SOURCE_URL, archiveSha256=ARCHIVE_SHA256,
                license="CC BY-NC-SA 4.0", modelVersion=VERSION, cohort="Study-defined type 2 diabetes group",
                patients=len(selected), patientsWithPairs=len(patients), candidates=counts["candidates"],
                forecasts=counts["forecasts"], mealsWithPairs=counts["mealsWithPairs"],
                exclusions=dict(sorted(skipped.items())), horizons=horizons,
                method=dict(sensor="Dexcom G6 Pro", historyMinutes=120, minimumDistinctBreakpoints=6,
                            maximumSourceAgeMinutes=15, referenceGlucose=110, hba1c=7,
                            slowFraction=0.5, carbs="Published Carbs field as reported; assumed known at the meal",
                            history="Integer slope changes in the minute series, available after the next detected knot and its following minute, carried forward on a 5-minute grid",
                            targets="Exact horizon timestamps from the released minute grid, including interpolation; breakpoint-only sensitivity subset"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        report = run_archive(args.archive)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    except (OSError, ValueError, KeyError, BadZipFile) as error:
        parser.exit(1, f"CGMacros benchmark failed ({type(error).__name__}). Check the source archive and checksum.\n")
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
