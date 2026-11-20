# Glucose forecast benchmark

The meal-linked workflow compares one saved forecast with later glucose readings.
This benchmark repeats that comparison across meals. It evaluates the continuous
glucose curves from the physiological twin. The event classifier has its own
evaluation in the [model card](MODEL_CARD.md).

## CGMacros meal-aware replay

The official CGMacros v1.0.0 archive passed the publisher's SHA-256 check. The
replay used the study-defined type 2 diabetes group (HbA1c greater than 6.4 in
the accompanying study data). All 14 participants contributed observations.
Of 455 logged meal starts, 230 met the forecast gates and 229 had a matched
target at one or more horizons.

| Minutes after meal | Matched | Last-reading MAE | Twin CGM-only MAE | Twin CGM + carbs MAE |
| ---: | ---: | ---: | ---: | ---: |
| 30 | 229 | 28.3 | 43.4 | 44.1 |
| 60 | 227 | 48.2 | 70.5 | 52.9 |
| 120 | 227 | 54.5 | 76.0 | 51.9 |

Errors are in mg/dL. Adding the meal carb estimate lowered twin error at 60 and
120 minutes. The last-reading baseline had the lowest error at 30 and 60 minutes.
The meal-aware twin had the lowest error at 120 minutes. These are descriptive
results from a single pilot cohort.

The CGMacros replay uses the same frozen twin in both arms, with the same input
history and fixed reference settings. Only the carbohydrate input at the logged
meal start changes. It uses the published `Carbs` values as reported, assuming
they are known at mealtime in this retrospective experiment. The last-reading
baseline holds the latest available reconstructed value constant.

The published CGM grid contains interpolation. For glucose inputs, the tool
identifies conservative candidate sensor readings at integer-valued slope changes
above the maximum rounding error. It makes each candidate available only after
the following slope change and its adjacent minute have occurred. It carries
those values onto the five-minute model grid for up to 15 minutes and requires
six distinct source points in the two-hour history. These rules omit 191 logs
with stale or insufficient history. Another 33 had an overlapping meal log and
one lacked usable carbohydrate data.

Targets come from the exact horizon timestamps in the published Dexcom grid.
Those values may be interpolated. A separate sensitivity check compares the
three forecasts at 31, 35 and 32 target timestamps that are also reconstructed
sensor readings. It shows the same ranking between the meal-aware twin and
last-reading baseline at each horizon.

```powershell
.\.venv-twin\Scripts\python.exe -m tools.benchmark_cgmacros `
  data/private/cgmacros-v1.0.0/CGMacros_dateshifted365.zip `
  --output research-results/cgmacros-benchmark.json
```

The tool reads CSVs directly from the verified ZIP and exports aggregate JSON.
The Evidence page includes those aggregates and the source attribution.
[CGMacros v1.0.0, PhysioNet (CC BY-NC-SA 4.0)](https://physionet.org/content/cgmacros/1.0.0/) ·
[Study methods](https://www.nature.com/articles/s41597-025-05851-7)

## Results from 20 November 2026

The CGM-only replay used ShanghaiT2DM v5's frozen, patient-level test split.
There were 603 candidate meal records from 15 patients. The replay issued 501
forecasts, all with at least one exact follow-up observation.

| Minutes after meal | Matched | Missing | Conflicting | Twin MAE (mg/dL) | Last-reading MAE (mg/dL) |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 30 | 501 | 0 | 0 | 32.7 | 16.3 |
| 60 | 500 | 1 | 0 | 48.3 | 31.5 |
| 120 | 498 | 3 | 0 | 58.3 | 41.6 |

Holding the last reading constant had lower mean absolute error at every horizon.
The result covers one cohort and the short-history model with fixed prior parameters.
The supplied tables contain self-reported food descriptions and weights. The meal
eligibility run found no structured carbohydrate grams among the 506 logs that
passed the meal-description and overlap checks. Meal-aware performance on this Shanghai cohort remains unmeasured. The separate CGMacros and BIG IDEAs results are available in Evidence.

Six synthetic meals exercise the meal-aware method, including a missing reading
and a conflicting timestamp. Evidence links to the largest improvement and largest
miss relative to the last-reading baseline, among cases with all three horizons.
Each case includes the meal, the exact input history, the saved curve, the
observations and a downloadable JSON snapshot.

## Replay rules

- Start forecasts at the logged meal time. Use up to two hours of preceding CGM
  plus the mealtime reading. The research source uses measurement timestamps
  as the available proxy for arrival. Naive source timestamps are interpreted
  in Shanghai time (UTC+08:00).
- Keep exact samples on the model's five-minute grid relative to the meal. Require
  an unambiguous baseline and apply the engine's preceding-reading availability
  check. Use fixed inputs of 110 mg/dL for reference glucose and 7% for HbA1c.
  The short input prefix uses the model's prior parameters.
- Skip unavailable meal descriptions, duplicate meal timestamps and a second
  recorded meal up to and including +120 minutes. That second-meal filter
  defines the retrospective cohort. Its timing never enters a forecast.
- A meal-aware run requires explicit carbohydrate grams. The current meal
  goes in the scenario, with a fixed 0.5 slow absorption fraction and zero
  hypothetical walking. Earlier unambiguous meals with carbohydrate entries
  may enter the input prefix. CGM-only sets the meal input to zero explicitly.
- Compare exact readings at +30, +60 and +120 minutes. Identical duplicate
  readings count once. Conflicting and missing readings are tracked and cannot
  contribute an error for either model. MAE averages the paired absolute errors
  in each row, so people with more eligible meals can contribute more pairs.

## Reproduce locally

Use the same Python environment as the model service. Run from the project root.

```powershell
$python = '.\.venv-twin\Scripts\python.exe'
& $python tools/benchmark_twin.py --synthetic --output research-results/twin-benchmark-synthetic.json

$tables = 'C:/Users/subha/Downloads/happyhealth-digital-twin-data-v1/data/processed/shanghai-t2dm'
& $python tools/benchmark_twin.py --shanghai $tables --output research-results/twin-benchmark-meal-eligibility.json
& $python tools/benchmark_twin.py --shanghai $tables --cgm-only --output research-results/twin-benchmark-shanghai.json
```

`$tables` points to the folder containing `patient_splits.csv`, `glucose_readings.csv`
and `meal_events.csv`. The tool enforces the bundle's seed-42 70/15/15 manifest and
checks that each source row's split agrees with it. A meal-aware research run can
accept `--meal-carbs path/to/carbs.csv` with the header
`recording_id,meal_id,carbs_grams` and one verified entry per included meal.
The runtime writes aggregate-only research reports. The dashboard uses those
aggregate snapshots and fabricated case inputs.

A downloaded synthetic case can be reproduced using the existing evaluator.

```powershell
& $python tools/evaluate_twin.py path/to/glucotwin-synthetic-1.json --output research-results/reproduced.json
```

Research results are derived from the ShanghaiT1DM and ShanghaiT2DM dataset
(version 5, CC BY 4.0) using the HappyHealth prepared tables.
[Dataset](https://figshare.com/articles/dataset/Diabetes_Datasets/20425518/5) ·
[Associated paper](https://www.nature.com/articles/s41597-023-01940-7) ·
[Project attribution](DATA_LICENSE_AND_ATTRIBUTION.md)
