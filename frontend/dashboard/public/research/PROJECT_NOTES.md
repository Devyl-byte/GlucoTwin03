# GlucoTwin: technical and design notes

These supporting notes were moved out of the Evidence page to keep model evaluation easy to read.

## Software architecture

Spring Boot loads synthetic patient profiles, receives timestamped glucose over HTTP and seeds the separate seven-day synthetic patient. The React dashboard calls Spring, which stores readings, meal records, scoring attempts and forecast snapshots in H2.

FastAPI provides the fitted 120-minute event classifier and a separate six-state physiological model for glucose curves. The classifier uses the selected mealtime and its preceding history. The physiological model uses readings through the forecast origin and eligible meal/activity context. Later observations belong to follow-up. Failed inference returns an unavailable state.

The workspace links a meal record to its saved physiological forecast and exact +30, +60 and +120 minute observations. The meal can carry an estimate from selected USDA foods and edible portions. Spring stores the estimate and the final entered grams.

In the repository, see `docs/ARCHITECTURE.md`, `docs/API_CONTRACT.md` and `docs/MEAL_FORECAST_FOLLOWUP.md`.

## Meaning of the visual twin

The body and organs are generic educational geometry. Glucose overlays follow display rules. A base arc shows the saved, uncalibrated event score; an optional blue outline marks recorded medication context. These graphics do not measure organ health or simulate treatment effects.

The organ viewers include anatomy references beside the relevant structures. The repository also documents appearance choices in `docs/ANATOMY_APPEARANCE.md`.

## Interface references

These informed presentation and interaction design. They do not validate GlucoTwin's model.

- [Specify: charcoal and violet visual direction](https://specifyapp.com/)
- [Dexcom Clarity: glucose reports](https://provider.dexcom.com/products/dexcom-clarity)
- [Tidepool: patient data views](https://www.tidepool.org/providers/viewing-patient-data)
- [Unlearn: digital twin communication](https://www.unlearn.ai/)
- [Visual-conversational risk explanation research](https://arxiv.org/html/2507.02920v1)
- [Uncertainty dashboard design study](https://dx2905.github.io/FnuGauravWeb/assets/papers/paper-draft.pdf)

## Data and model references

- [ShanghaiT1DM and ShanghaiT2DM dataset, version 5](https://doi.org/10.6084/m9.figshare.20425518.v5)
- The downloadable `MODEL_CARD.md` covers the ShanghaiT2DM-derived event classifier and its patient-level test split.
- The Evidence page separately reports continuous forecast performance on ShanghaiT2DM, CGMacros and BIG IDEAs Lab against the last available glucose reading. See `docs/TWIN_FORECAST_BENCHMARK.md` in the repository.
- The seven-day patient and fitted-parameter replay use synthetic readings. In the live workspace, forecasts against this patient's seeded observations are retrospective. See `docs/PATIENT_WEEK_AND_COHORTS.md` in the repository.

## Future validation

The validation roadmap is available as an expandable section in Future lab. Its slide download is retained there. The roadmap describes future work, not completed validation.
