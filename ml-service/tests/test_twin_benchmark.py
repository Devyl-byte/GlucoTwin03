import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from tools.benchmark_twin import (
    Meal, compare_horizons, forecast_request, run_benchmark, synthetic_recordings,
)
from tools.benchmark_cgmacros import confirmed_breakpoints, prepare_history, sealed_readings
from app.twin_engine import calculate


class TwinBenchmarkTest(unittest.TestCase):
    def test_future_glucose_changes_errors_but_cannot_change_the_forecast(self):
        record = synthetic_recordings()[0]
        meal = record.meals[0]
        first = forecast_request(record, meal, cgm_only=False)
        first_result = calculate(first)
        first_comparison = compare_horizons(record.readings, meal.at, first_result)

        record.readings[meal.at + timedelta(minutes=30)] = {300}
        record.meals.append(Meal("future", meal.at + timedelta(minutes=20), carbs=80))
        second = forecast_request(record, meal, cgm_only=False)
        second_result = calculate(second)
        second_comparison = compare_horizons(record.readings, meal.at, second_result)

        self.assertEqual(first.model_dump(), second.model_dump())
        self.assertEqual(first_result["inputHash"], second_result["inputHash"])
        self.assertEqual(first_result["curve"], second_result["curve"])
        self.assertEqual(second_comparison[0]["observed"], 300)
        self.assertNotEqual(first_comparison[0]["twinError"], second_comparison[0]["twinError"])

    def test_matching_excludes_missing_and_conflicting_samples_from_both_models(self):
        record = synthetic_recordings()[-1]
        report = run_benchmark([record], synthetic=True)
        exact, missing, conflicting = report["horizons"]
        self.assertEqual(exact["matched"], 1)
        self.assertEqual(exact["persistenceMae"], 29)
        self.assertEqual(missing["missing"], 1)
        self.assertEqual(conflicting["conflicting"], 1)
        for row in (missing, conflicting):
            self.assertEqual(row["matched"], 0)
            self.assertIsNone(row["twinMae"])
            self.assertIsNone(row["persistenceMae"])

    def test_missing_carbs_require_explicit_cgm_only_run(self):
        record = synthetic_recordings()[0]
        original = record.meals[0]
        record.meals[0] = Meal(original.meal_id, original.at)
        meal_aware = run_benchmark([record], synthetic=False)
        cgm_only = run_benchmark([record], synthetic=False, cgm_only=True)
        self.assertEqual(meal_aware["exclusions"], {"missingCarbohydrates": 1})
        self.assertEqual(meal_aware["forecasts"], 0)
        self.assertEqual(cgm_only["forecasts"], 1)
        self.assertEqual(cgm_only["cases"], [])

    def test_cgmacros_meal_baseline_does_not_use_an_unfinished_interpolation_span(self):
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        at = lambda minute: start + timedelta(minutes=minute)
        # Source knots at minutes 5, 10, 15 and 20 with opposite slopes.
        readings = {at(i): {float(100 + i % 10 if i % 10 <= 5 else 110 - i % 10)}
                    for i in range(26)}

        def history(source):
            ready = sealed_readings(confirmed_breakpoints(source))
            return prepare_history(ready, [row[0] for row in ready], at(15))

        inputs, distinct = history(readings)
        # The knot at minute 10 needs the next knot and minute 16.
        self.assertEqual(inputs[-1], {"observedAt": at(15), "glucoseMgDl": 105})
        self.assertEqual(distinct, 1)
        self.assertEqual(history({stamp: value for stamp, value in readings.items() if stamp <= at(15)}),
                         (inputs, distinct))

    def test_cgmacros_rounding_does_not_create_sensor_knots(self):
        start = datetime(2026, 1, 1, tzinfo=timezone.utc)
        values = (99.7, 99.8, 100.0, 100.1, 100.3)
        readings = {start + timedelta(minutes=i): {value} for i, value in enumerate(values)}
        self.assertEqual(confirmed_breakpoints(readings), [])


if __name__ == "__main__":
    unittest.main()
