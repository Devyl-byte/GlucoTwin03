# Meal record, forecast and observed response

Implemented 17 November 2026. Synthetic demo patients only.

## Use the connected workflow

1. In **Meal & score**, simulate a custom meal. **Use this meal in daily record**
   transfers the description, selected baseline timestamp and saved score ID.
2. Enter **Meal carbohydrate (g)** directly or use **Estimate carbohydrate from ingredients**
   with selected USDA foods and edible weights. Review the estimate before saving.
   Choose planned/hypothetical or recorded synthetic meal. A daily record can
   also be created without a classifier score.
3. Save the record. Each meal has an immutable ID and UTC timestamp on the
   five-minute grid. The date filter supports multiple meals and multiple days.
   Retrying unchanged fields uses the same request ID and does not duplicate a meal.
4. Choose **Forecast this meal**. The glucose step selects the meal timestamp.
   Its saved carbohydrate and absorption fraction are locked for the linked request.
   A matching CGM sample and enough preceding history are required. A meal on a
   date without CGM cannot produce a forecast.
5. **Run & save twin forecast** stores a frozen meal snapshot, observed input prefix,
   model state, scenario and curves. The linked meal enters the scenario once;
   it is not also included in the assimilated history at the origin. Earlier
   recorded meals enter historical context; planned meals do not.
6. **Compare with later readings** opens Follow-up for this exact forecast ID.
   The table updates as synthetic CGM readings arrive. It compares exact timestamps
   at +30, +60 and +120 minutes. The full forecast/comparison can be downloaded as JSON.

Recorded meals and classifier what-if results remain different concepts. A linked
classifier score must match the meal description and its original baseline time.
Changing either field removes that link. The custom meal form can now issue a fresh event score at the new meal time when the nine required CGM slots exist. See [patient week and cohort guide](PATIENT_WEEK_AND_COHORTS.md).

## Comparison rules

- A forecast is marked prospective only if no post-origin readings in its
  two-hour window had arrived when the result was issued. This describes demo
  arrival order, not independent clinical validation.
- Numeric errors are reported only for prospective forecasts linked to a recorded
  meal with no hypothetical walking. Planned/unlinked scenarios and retrospective
  reruns show observations but do not claim forecast-error evidence.
- Signed error is projection minus observation. Absolute errors and mean absolute
  error use only matched, unambiguous samples. The comparison baseline holds the
  last input glucose constant; it is not the counterfactual no-meal curve.
- No reading at a horizon means awaiting or missing, depending on how far the
  received timeline has progressed. There is no interpolation or zero substitution.
- Different values at the same timestamp are conflicting and excluded. Duplicate
  values do not create extra evaluation pairs.
- Follow-up never changes the frozen forecast. The comparison is calculated from
  current observations and includes its refresh time and contributing event IDs.
- This is descriptive feedback for one synthetic meal. It does not establish
  accuracy, interval calibration, causal meal effects or treatment benefit.

## API additions

All routes below are under `/api/patients/{patientId}/twin`.

| Method / path | Purpose |
|---|---|
| GET `/meals` | This patient's saved daily meals, newest meal timestamp first |
| POST `/meals` | Save an immutable planned/recorded meal with retry deduplication |
| POST `/forecasts` | Existing endpoint; optional `mealId` links the record |
| GET `/forecasts/{forecastId}` | Retrieve the full immutable result, including older results |
| GET `/forecasts/{forecastId}/comparison` | Current exact-horizon follow-up and eligibility |

Example meal request:

```json
{
  "requestId": "a-client-generated-unique-id",
  "description": "Synthetic rice lunch",
  "observedAt": "2026-10-30T12:00:00Z",
  "carbsGrams": 45,
  "slowFraction": 0.5,
  "kind": "recorded",
  "sourceSimulationId": null
}
```

With the optional `ingredients` array, each item supplies `foodId` from
`GET /api/foods` and edible `grams`. The response records the estimate and the
entered `carbsGrams`. The forecast uses the entered value.

Carbohydrate is 0–200 g and absorption fraction is 0–1. Description is required and
limited to 500 characters. Duplicate recorded meals at the same timestamp conflict;
they are not silently merged. A source simulation must belong to the same patient.

The linked forecast request supplies its saved `mealId`, matching `origin`, and
the same carbohydrate/fraction under `scenario`. Server validation enforces those
matches; a forged cross-patient meal or forecast ID cannot be used. Unknown manual
carbohydrate context conflicting with a meal produces an explicit error rather
than double counting. Records use the existing persistent H2 volume.

## Docker verification and local certificate support

The ordinary command remains `docker compose up --build -d`.

On this machine Avast intercepts HTTPS using a root already trusted by Windows.
The container build initially rejected it. Optional build secrets now supply that
validated root for Maven, pip and npm; TLS verification stays enabled. The root
file and local override are ignored by Git and excluded from the build context.
The runtime images do not receive the certificate files or build trust store.

```powershell
# Only for an HTTPS-inspected Windows environment:
powershell -File tools/Prepare-LocalBuildCA.ps1
docker compose -f compose.yaml -f compose.local-ca.yaml up --build -d
```

The helper performs normal hostname/chain validation before exporting the issuing
root. It never accepts a failed chain. This follows Docker's
[build-secret mechanism](https://docs.docker.com/build/building/secrets/).

`tools/verify_meal_chain.py` is a synthetic-only acceptance tool intended for an
isolated Compose project/volume. It creates test meals and readings. Its `--verify`,
`--unavailable` and `--recovery` modes check persistence and dependency handling
against the saved evidence file. Never run its initial write mode on a real-data
system. Evidence: [Docker meal-chain acceptance](research/meal_chain_docker_2026-11-17.json).

The backend tests cover identity, duplicate requests, timestamp validation,
historical meal context, prospective/retrospective eligibility, missing samples,
conflicting readings and immutable results. Browser tests exercise the real
Spring/FastAPI path, score-to-record transfer, multiple dates, missing-CGM gating,
patient isolation, persistence through reload, 3D selection and JSON export.
