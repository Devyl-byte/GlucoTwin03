# Architecture

## Runtime components

| Component | Role |
|---|---|
| React and Three.js dashboard | Presents the patient workspace, event score, selected glucose sample, 3D viewer and follow-up. Its runtime API calls go to Spring. |
| Spring Boot | Loads synthetic profiles, ingests and deduplicates readings, assembles model inputs, calls FastAPI, and serves the patient, scoring, meal and follow-up APIs. |
| FastAPI | Runs the fitted scikit-learn event classifier and the separate six-state physiological glucose model. |
| H2 | Persists readings, scoring attempts, meal records, forecast snapshots and review notes. Compose mounts the named `h2-data` volume. |
| CGM replay publisher | Sends timestamped fixture readings to Spring over HTTP for `DEMO-001` and `DEMO-002`. It exits after replay. |
| Seven-day seed | Spring loads 2,016 synthetic CGM readings and 21 recorded meals for `WEEK-001` from its packaged fixture on first startup. |

```text
React + Three.js dashboard <-----HTTP-----> Spring Boot <----> FastAPI
CGM replay publisher ------------HTTP------------^  |
Packaged profiles and week fixture --startup-----^  +<-------> H2
```

The dashboard is on port `3000`, Spring on host port `8080`, and FastAPI on port `8000` inside the Compose network. The replay publisher needs no broker or hardware. [Setup guide](SETUP_AND_TOOLS.md)

## How one meal moves through the system

1. **Select a patient and UTC baseline.** The custom what-if classifier uses the patient's profile and nine readings at 15-minute offsets from −120 through 0 minutes. The original recorded-meal score uses the profile's baseline.
2. **Score the event.** Spring builds the 43 documented features and calls FastAPI. The fitted pipeline imputes, adds missing indicators, scales and scores with logistic regression. The response contains the uncalibrated event score, horizon and leading factors. Custom simulations and prediction journal attempts are saved separately. [Feature dictionary](FEATURE_DICTIONARY.md) · [Model card](MODEL_CARD.md)
3. **Record the meal.** An optional link connects a saved classifier simulation to a meal with the same description and timestamp. The record stores explicit carbohydrate grams and, when supplied, ingredient weights, catalog sources and the estimated total. [Meal record and follow-up](MEAL_FORECAST_FOLLOWUP.md)
4. **Forecast the glucose curve.** Spring sends the observed history up to the chosen origin plus eligible meal/activity context to the physiological model. FastAPI assimilates glucose measurements and computes the projected curves. Spring stores the input snapshot and result under a forecast ID. The dashboard can reopen the saved result and show a selected point on the 3D model. [Physiological twin](TWIN_INTEGRATION.md)
5. **Compare with later readings.** Spring retrieves the saved forecast and matches later observations at exactly +30, +60 and +120 minutes. It reports errors when the meal, timing and coverage meet the eligibility rules. The original classifier journal separately tracks sampled event outcomes and append-only review notes. [Forecast comparison rules](MEAL_FORECAST_FOLLOWUP.md#comparison-rules) · [Journal workflow](WORKFLOW_GUIDE.md)

## Data and failure behavior

- Replaying the same CGM event ID and content is idempotent. Changed content under an existing ID returns a conflict.
- Readings after the selected origin belong to follow-up. The classifier snapshot and saved physiological forecast preserve the inputs and outputs used at issuance.
- Model failures surface as `unavailable`. A failed classifier attempt can appear in its journal. A failed physiological forecast does not create a successful forecast record.
- The public workflow uses synthetic patients. The seven-day fixture already contains later readings, so a live forecast against it is retrospective. Offline cohort results and the saved seven-day fitting replay have their own evaluation paths. [Patient week and cohort evidence](PATIENT_WEEK_AND_COHORTS.md)

[API contract](API_CONTRACT.md)
