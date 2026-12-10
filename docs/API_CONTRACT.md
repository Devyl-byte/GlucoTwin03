# API Contract

The routes below match the implemented local prototype. The FastAPI model service remains internal to the Compose network.

## Custom meal scoring and food catalog

| Method | Path | Behavior |
|---|---|---|
| POST | `/api/patients/{id}/meal-simulations` | Run the event classifier for a hypothetical meal and save its input snapshot and result in H2 |
| GET | `/api/patients/{id}/meal-simulations` | List the 20 most recent attempts for this patient |
| GET | `/api/foods` | List the bundled USDA foods with carbohydrate per 100 g and source links |

The scoring request accepts `description`, `categories`, `portionGrams`, `minutesSincePreviousMeal` and an optional ISO timestamp `baselineAt`. Omit `baselineAt` to use the profile's original mealtime. A supplied timestamp must lie on the five-minute UTC grid. The classifier needs the nine exact 15-minute offsets through that time. Missing or conflicting slots produce a saved `insufficient_data` result. Custom simulations use a separate table from the original-meal journal. [Meal simulator schema and validation](MEAL_SIMULATOR.md#api)

The shared model contract is recorded in [contracts/v1.json](../contracts/v1.json). The assembled stack was verified in the [2 November acceptance run](MVP_ACCEPTANCE.md).

## CGM ingestion (Spring Boot)

`POST /api/cgm/events`

Request:
```json
{
  "patientId": "DEMO-001",
  "eventId": "DEMO-001-0001",
  "observedAt": "2026-10-30T10:00:00Z",
  "glucoseMgDl": 142,
  "source": "synthetic-cgm-replay"
}
```

Spring stores each event once. A repeated `eventId` is an idempotent duplicate only when patient, observation timestamp, glucose and source match. Changed content under the same ID returns HTTP 409 and preserves the original. Event IDs are limited to 120 characters; patient IDs and sources to 80. Glucose must be finite and within the existing 40–500 mg/dL transport limits.

## Patient workflow readiness

`GET /api/patients/{id}/readiness` is read-only. It reports the nine exact history slots, missing/conflicting data, model readiness, latest receipt timestamp, saved attempt/review state and suggested next action. It never requests a prediction. See [readiness-v1.json](../contracts/readiness-v1.json) and [Phase 1 Strengthening](PHASE1_STRENGTHENING.md). The raw `/cgm` route includes stored `receivedAt`; older null timestamps are not invented.

## ML service (FastAPI), internal only

`POST /predict`

Request contains all 43 numeric feature names and values documented in `FEATURE_DICTIONARY.md` and `model_metadata.json`, plus the fixed horizon. The implementation must reject missing or unexpected feature names; an abbreviated single-feature request is not scoreable.

Response:
```json
{
  "status": "available",
  "model_score": 0.37,
  "horizon_minutes": 120,
  "threshold": 0.5,
  "top_factors": [ { "feature": "baseline_glucose_mg_dl", "contribution": 0.0, "direction": "up" } ],
  "model_version": "shanghai-logistic-v1"
}
```

The numeric values above are examples, not a promised prediction for the demo patient. The score is uncalibrated and must not be labelled a clinical probability.

`GET /health` -> `{ "status": "ok", "model_loaded": true, "model_version": "shanghai-logistic-v1" }`

## Fusion API (Spring Boot), used by the dashboard

| Method | Path | Returns |
|---|---|---|
| GET | `/api/patients` | Synthetic scenarios `DEMO-001`, `DEMO-002` and `WEEK-001` (`patientId`, `displayName`) |
| GET | `/api/patients/{id}` | Static record + latest fused state |
| GET | `/api/patients/{id}/cgm` | Recent readings |
| POST | `/api/patients/{id}/refresh` | Triggers a prediction |
| GET | `/api/patients/{id}/prediction` | Score, horizon, factors or `unavailable` |

### Unavailable state

```json
{ "status": "unavailable", "reason": "ml_service_unreachable" }
```

The dashboard displays an unavailable score state when model inference fails.

## Additive research workflow contract

`contracts/workflow-v1.json` extends the frozen ML contract without changing the target, feature list or `/predict` payload. The patient overview now also returns `journal`, including its current saved result identity (null `predictionId` when no attempt exists). `currentMeal` includes `mealId`, `baselineAt` and `clockMode: synthetic_replay`. Its `cgmHistory` is bounded to the recorded pre-meal window; the raw `/cgm` endpoint includes any later ingested observations. New CGM records expose `receivedAt` alongside observation time; historical pre-extension rows may have no receipt timestamp.

| Method | Path | Behavior |
|---|---|---|
| GET | `/api/worklist` | Latest saved attempt, or unsaved status row, for each enabled synthetic patient/meal; no record creation |
| GET | `/api/patients/{id}/journal` | Saved attempts, newest first, including superseded versions |
| GET | `/api/journal/{predictionId}` | Immutable snapshot/output plus derived follow-up and append-only reviews |
| POST | `/api/journal/{predictionId}/reviews` | Append `{"action":"reviewed","note":"Fictional demo review"}` or `action:"reopened"`; nonblank note, max 1000 characters |
| POST | `/api/demo/patients/{id}/follow-up` | Append fictional fixture observations with `{"stage":"partial"}`, `"gap"` or `"complete"`; requires a previously saved attempt; no model call |

`POST /api/patients/{id}/refresh` retains its prediction response shape and now saves a new attempt in H2. Insufficient history returns a specific reason such as `missing_history_offset_45`; model outage remains unavailable/null. Available results with malformed score/horizon/threshold/flag are withheld as `invalid_model_response`. All nine exact 15-minute pre-meal offsets must be present and unambiguous; equivalent duplicates are collapsed.

Saved result fields: `predictionId`, `patientId`, `displayName`, `mealId`, `baselineAt`, `computedAt`, `horizonEnd`, `clockMode`, `inputHash`, `prospective`, `superseded`, `inputChanged`, `baselineGlucoseMgDl`, `baselineAlreadyHigh`, `qualityIssues`, `prediction`, `snapshot`, `outcome`, `reviewState`, `reviews`. `inputHash` fingerprints the serialized API input snapshot; it is not a model-artifact hash. `computedAt` records result issuance, including failed attempts, rather than an internal model execution timestamp.

Outcome fields include `status`, `expectedSamples:8`, `receivedSamples`, `complete`, `conflictingTimestamps`, nullable `eventObserved`, `reaches180`, `rises40`, `observedMaxMgDl`, `observedRiseMgDl`, `predictionMatched`, valid `readings` and an interpretation note. Statuses: `awaiting_outcome`, `partial_follow_up`, `insufficient_follow_up`, `event_observed`, `no_event_observed_complete`.

A positive valid sample can establish an observed event with partial coverage. A nonpositive incomplete/conflicted window remains unknown. Eight expected samples do not establish continuous coverage. Prediction comparison is withheld for unavailable scores, unknown outcomes, retrospective receipt timing or changed inputs. Review state is `awaiting_review` or `reviewed`; reviews have `recordedAt`, `action`, `note`, without verified staff identity.

Replay response: `{"synthetic":true,"stage":"complete","accepted":8,"duplicates":0,"modelScored":false}`. Repeated stages retain stable event IDs, report duplicates, and do not erase prior observations. The synthetic timeline is shared from `follow_up_synthetic.json`. This replay applies to `DEMO-001` and `DEMO-002`. A missing saved attempt or a replay request for `WEEK-001` returns 409. Invalid action, stage or note returns 400. Public application input remains synthetic-only. [Journal examples](WORKFLOW_GUIDE.md)



## Daily meals and physiological forecasts

The paths below are relative to `/api/patients/{id}/twin`.

| Method | Path | Behavior |
|---|---|---|
| GET | `/meals` | List the patient's saved meals by descending meal time |
| POST | `/meals` | Save a planned or recorded synthetic meal with request-ID deduplication |
| GET | `/context` | List the patient's timestamped meal and activity context |
| POST | `/context` | Add context. Identical submissions are idempotent. |
| GET | `/forecasts` | List the latest 20 saved physiological forecasts |
| POST | `/forecasts` | Simulate and save a forecast. A supplied `mealId` must match the patient's saved meal, origin and scenario inputs. |
| GET | `/forecasts/{forecastId}` | Return the exact saved input snapshot and forecast |
| GET | `/forecasts/{forecastId}/comparison` | Return current observations and comparison eligibility at +30, +60 and +120 minutes |

A meal request supplies `carbsGrams` directly and may include `ingredients` with `foodId` and edible `grams`. When supplied, Spring uses the bundled catalog to return `carbEstimate` with component foods, the estimated total and the entered total. The entered grams are used for the linked forecast. [Meal request examples and comparison rules](MEAL_FORECAST_FOLLOWUP.md)

An unavailable physiological result has no successful forecast record. FastAPI exposes the internal `POST /twin/forecast` endpoint. [Model and API details](TWIN_INTEGRATION.md#apis)
