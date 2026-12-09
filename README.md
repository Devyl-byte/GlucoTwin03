# GlucoTwin

> **Research prototype under construction.** Demo inputs are synthetic. The included research model is uncalibrated and not clinically validated. No diagnosis, dosing, or emergency use.

GlucoTwin combines a synthetic health record, replayed CGM readings and meal details in a doctor-facing research workspace. It produces a **120-minute event score**, can simulate a separate **glucose curve**, and lets you reopen a saved forecast to review later readings.

Our work has two product phases: **Phase 1 - working research prototype** and **Phase 2 - simulated future vision**. Start with [Our Two Phases](docs/PROJECT_PHASES.md) and use the [Phase Checklist](docs/PHASE_CHECKLIST.md) to keep working features, pending assembly and mocked future capabilities clear.

**3 November interface update:** the supplied interactive anatomy hero is the first landing section. The existing patient workspace, Evidence and Future lab now share its design and procedural 3D model. See [UI integration](docs/UI_INTEGRATION_2026-11-03.md) for source files, data boundaries and verification.

**Custom meal input:** Patient workspace accepts a meal description, food groups, portion weight and a selected UTC mealtime for fitted-model what-if scoring. Attempts persist separately in H2 and can be reopened. The optional 3D view marks the returned score. [Meal simulator](docs/MEAL_SIMULATOR.md)

**Visual twin demo:** Patient workspace includes five optional scripted scenarios, unusual-reading display rules and a fictional falling-trend clock. The body also has separate saved-score and medication-context markers. These additions are not validated low-glucose or treatment forecasts; see [Visual twin and projection](docs/VISUAL_TWIN_AND_PROJECTION.md).

**2 November update:** the assembled Docker stack was verified and both synthetic patients return actual fitted-model scores. Phase 1 now includes a readiness-guided flow, strict event identity checks, clearer connection handling and optional 3D overlay motion. See [Phase 1 Strengthening](docs/PHASE1_STRENGTHENING.md) for verified results and remaining acceptance checks.

**Getting started.** [Run the current prototype](#run-the-current-prototype) or [reproduce the week and cohort results](docs/PATIENT_WEEK_AND_COHORTS.md).

## Prediction target

**Real-data research input:** Node 1 now supports local validation of de-identified, permitted real-derived records. See [Research Input Guide](research/README.md). The public dashboard remains synthetic; this separate validation path does not send data to Spring or perform model inference.

At the meal-time baseline, the model looks 120 minutes ahead. An event is glucose >= 180 mg/dL **or** a rise >= 40 mg/dL from baseline, at any point in the window. See [Clinical Scope](docs/CLINICAL_SCOPE.md).

**Physiological twin integration:** the workspace now calls a separate six-state backend twin with UKF updates, meal/walk comparison curves, gated patient calibration, drift handling, simulation bands and persisted results. CGM summaries and optional recorded wearable context accompany the forecast. Short demo histories use prior parameters. See [Twin integration](docs/TWIN_INTEGRATION.md) for the exact behavior, API and tests.

## Demo architecture

**Connected workspace (17 November):** a three-step patient flow now links meal
scoring, the recorded timeline and 3D twin, physiological comparisons, and follow-up.
Saved forecasts can be reopened and inspected on the same twin. See
[Connected workspace](docs/CONNECTED_WORKSPACE.md).

**Meal-to-outcome chain:** daily synthetic meal records now link a saved meal
score, explicitly entered carbohydrate, a frozen physiological forecast and exact
30/60/120-minute observed comparisons. See [Meal forecast follow-up](docs/MEAL_FORECAST_FOLLOWUP.md)
for usage, comparison eligibility and Docker verification.

```text
Synthetic EHR + CGM fixture
          │
          ▼
Deterministic replay publisher ──HTTP──> Spring Boot fusion API ──> H2
                                                │
                                                ├──> FastAPI + fitted model
                                                │
                                                └──> React dashboard
```

No physical IoT device or MQTT broker is needed. The browser calls Spring Boot only. If the model is unavailable, the API must return `unavailable` instead of inventing a score.

## Demo assets in this workspace

Core runtime acceptance passed on 2 November in a separate fresh-volume Docker project: real inference for both patients, ML outage/recovery, frozen snapshots, replay/review persistence and matched PDF exports. See [MVP acceptance evidence](docs/MVP_ACCEPTANCE.md) for commands, result IDs and remaining boundaries.

The dashboard now includes an [interactive 3D anatomy view](docs/ANATOMY_VIEW.md): full body, zoom toward the pancreas, selectable glucose-related organs/tissues, and patient context. Geometry and organ colors are educational illustrations and do not represent measured organ function.

The [combined 3D patient experience](docs/DYNAMIC_TWIN_GUIDE.md) makes this the main view: Phase 1 follows received synthetic glucose samples; Phase 2 plays clearly labelled fictional future stories. A shared timeline drives numbers, overlay color/brightness and opt-in particle playback. Mock curves never replace model scores or enter saved research records.

The [GSAP visual pass](docs/GSAP_VISUALS.md) adds camera transitions, coordinated entrances, phase-label fades and workflow progress animations, with reduced-motion support and updated desktop/mobile styling.

The [anatomy appearance notes](docs/ANATOMY_APPEARANCE.md) document the researched tissue palette, neutral lighting, optional glucose overlay, source references and remaining anatomical limitations.

The [organized website](docs/SITE_REDESIGN.md) now opens with an Overview, with separate Patient workspace, Evidence and Future lab destinations. Open `http://localhost:3000/#workspace` for the working patient flow. The workspace keeps one main glucose timeline and one score-and-save action.

The six-step guided anatomy tour is retained in the source. **Download research summary** saves the selected dashboard snapshot as a PDF with observed history, returned score/factors, trace and limitations. See [Tour and Research Export](docs/TOUR_AND_RESEARCH_EXPORT.md) for usage and timestamp limits. Neither feature changes model inference.

The [post-meal research workflow](docs/WORKFLOW_GUIDE.md) adds a two-patient worklist, immutable prediction attempts in H2, synthetic follow-up coverage/outcomes, append-only review/reopen notes and PDFs tied to saved result IDs. A missing follow-up sample cannot imply a negative outcome. The model and its 120-minute target are unchanged; the fictional future replay is workflow demonstration data, not clinical validation.

- `data/sample/demo_patient_001.json` and `data/sample/demo_patient_002.json` are synthetic patient and nine-reading CGM fixtures for public demo use. The dashboard scenario selector starts on the lower-score case; append `?patient=DEMO-002` to open the high-score case.
- `ml-service/app/artifacts/logistic_regression.joblib` is the candidate fitted research model; `model_metadata.json` records its version, 43 input features, preprocessing, and artifact SHA-256.
- `docs/FEATURE_DICTIONARY.md` and `docs/DATA_DICTIONARY.md` describe the model inputs and demo schema.
- `docs/DATA_LICENSE_AND_ATTRIBUTION.md` records the research dataset attribution and handling notes.

The model artifact hash matches the hash in its metadata. The FastAPI inference service and Spring feature builder use the recorded 43-feature schema and the fitted preprocessing pipeline; this is a deterministic research-demo path, not clinical validation. The participant-level processed research tables were **not** copied into this workspace; keep them out of the public demo and Git.

## Event classifier evidence

The event classifier was tested on 493 meals from a patient-level split.

| Metric | Model | Baseline |
|---|---:|---:|
| ROC AUC | 0.757 | 0.500 |
| Balanced accuracy | 0.673 | 0.500 |
| F1 | 0.742 | 0.757 (always-positive) |

At threshold 0.50, the confusion matrix is 117 TN, 76 FP, 78 FN, and 222 TP. Test event prevalence is 300/493 = **60.9%**. F1 does not beat the always-positive baseline. There are no confidence intervals, calibration, or external validation. See [Model Card](docs/MODEL_CARD.md).

## Run the current prototype

```sh
docker compose up --build
```

Open [Patient workspace](http://localhost:3000/#workspace) to log a meal and score it at its UTC mealtime. The ingredient lookup estimates carbohydrate from weighed portions and records the USDA sources. Open the [seven-day patient](http://localhost:3000/?patient=WEEK-001#patient-week) to inspect nine held-out meals and open one in the live twin. The original two short synthetic profiles remain available.

[Evidence](http://localhost:3000/#forecast-benchmark) compares the twin with the last glucose reading on matched meals. [Reproduction and source notes](docs/PATIENT_WEEK_AND_COHORTS.md) cover the synthetic week, independent cohort, patient-level uncertainty, nutrient estimates and automated checks.

## Documentation

| Document | Purpose |
|---|---|
| [Our Two Phases](docs/PROJECT_PHASES.md) | Working prototype versus simulated future vision |
| [Phase Checklist](docs/PHASE_CHECKLIST.md) | Simple progress and scope checks for both phases |
| [Dynamic Twin Guide](docs/DYNAMIC_TWIN_GUIDE.md) | Combined 3D modes, replay controls and visual meanings |
| [Build Plan](docs/BUILD_PLAN.md) | Dated implementation phases |
| [Clinical Scope](docs/CLINICAL_SCOPE.md) | Event definition and safety boundaries |
| [Architecture](docs/ARCHITECTURE.md) | Components and data paths |
| [Data Dictionary](docs/DATA_DICTIONARY.md) | Synthetic patient and CGM schema |
| [Feature Dictionary](docs/FEATURE_DICTIONARY.md) | Exact 43 model inputs |
| [API Contract](docs/API_CONTRACT.md) | Implemented service interfaces |
| [Connected Workspace](docs/CONNECTED_WORKSPACE.md) | Meal, glucose and follow-up steps |
| [Meal Forecast Follow-up](docs/MEAL_FORECAST_FOLLOWUP.md) | Daily meal records, saved forecasts and comparison eligibility |
| [Patient Week and Cohorts](docs/PATIENT_WEEK_AND_COHORTS.md) | Seven-day replay, USDA catalog and independent cohort methods |
| [Forecast Benchmark](docs/TWIN_FORECAST_BENCHMARK.md) | Continuous glucose forecast errors by cohort and horizon |
| [Model Card](docs/MODEL_CARD.md) | Training, metrics, and limits |
| [Shanghai baseline report](docs/SHANGHAI_BASELINE_MODEL.md) | Model evidence and interpretation |
| [Data preparation pipeline](docs/SHANGHAI_T2DM_PIPELINE.md) | Research data processing notes |
| [Data attribution](docs/DATA_LICENSE_AND_ATTRIBUTION.md) | Source dataset and license notes |
| [Setup and Tools](docs/SETUP_AND_TOOLS.md) | Tools, ports, and troubleshooting |
| [Demo Guide](docs/DEMO_GUIDE.md) | Demo script and Q&A |
| [Prep Responsibility Matrix](docs/PREP_RESPONSIBILITY_MATRIX.md) | AI and manual tasks |

## Data and license

The public demo patient and CGM values are synthetic. The candidate model was trained on ShanghaiT2DM-derived research data. Follow the attribution and handling notes in `docs/DATA_LICENSE_AND_ATTRIBUTION.md`; do not copy participant-level tables into the public repository. The project is licensed under the included MIT [LICENSE](LICENSE).

## Verification

The [verification workflow](.github/workflows/verify.yml) builds the dashboard and exercises the model, API, and isolated browser workflow. The November 2 assembly and October module plans in this repository are historical milestones. The working application uses HTTP replay, Spring, H2, FastAPI and React.
