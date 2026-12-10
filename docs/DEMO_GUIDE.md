# GlucoTwin demo guide

Start from the repository root with `docker compose up --build -d`. Check `docker compose ps -a` and open the [patient workspace](http://localhost:3000/?patient=DEMO-001#workspace). The one-shot CGM publisher can exit with code 0 after replaying the two short profiles. [Setup and troubleshooting](SETUP_AND_TOOLS.md)

## Five-minute walkthrough

| Time | Where to go | What to demonstrate |
|---|---|---|
| 0:00–0:35 | [Overview](http://localhost:3000/#overview) | A glucose trace shows the readings. GlucoTwin connects those readings to a meal, a saved forecast and later observations in one patient record. The anatomy viewer illustrates the selected data. |
| 0:35–1:40 | [Meal & score](http://localhost:3000/?patient=DEMO-001#meal-context) | Keep the default UTC baseline, review the description, food groups, total portion and minutes since the previous meal. Select **Simulate this meal** to show the uncalibrated 120-minute event score and leading factors. Use **Use this meal in daily record**, enter carbohydrate grams or use **Estimate carbohydrate from ingredients**, and select **Save meal record**. |
| 1:40–2:40 | **Glucose & twin** | From the saved record choose **Forecast this meal**, then **Run & save twin forecast**. The physiological model returns a glucose curve using the selected history and meal inputs. Select a projected sample to show it on the 3D body. |
| 2:40–3:15 | **Follow-up** | Choose **Compare with later readings** to open the same saved forecast. Show the +30, +60 and +120 minute rows. A planned meal shows observations when available, with numeric forecast errors withheld. |
| 3:15–4:05 | [Seven-day patient replay](http://localhost:3000/?patient=WEEK-001#patient-week) | Select a held-out meal. The saved replay compares fixed and fitted parameters across nine meals after fitting on days 1–4. **Open this meal in the live twin** loads the meal for a retrospective forecast because its later readings were already seeded. |
| 4:05–5:00 | [Evidence](http://localhost:3000/#evidence) | The event classifier scored 0.757 ROC AUC on 493 test meals. Its F1 was lower than the always-positive baseline. The continuous forecast has a separate comparison against the last-reading baseline, and the results vary by cohort. |

## Questions to prepare for

| Question | Answer |
|---|---|
| What event is scored? | Any sample reaching at least 180 mg/dL or rising at least 40 mg/dL above the meal baseline within 120 minutes. The score is uncalibrated. |
| What does the twin simulate? | The six-state physiological model updates its internal state from glucose history and uses meal carbohydrate and optional walking inputs to simulate a curve. The 3D body visualizes the selected value. |
| Where do the carbohydrate grams come from? | The meal record accepts a value entered directly or estimated from selected USDA food entries and edible portions. The saved record retains both the estimate and the value used. |
| Which results came from real research data? | ShanghaiT2DM was used for the event classifier and a separate CGM-only forecast replay. CGMacros and BIG IDEAs Lab supplied retrospective meal-aware evaluations. The public patient records and the seven-day fitting demo are synthetic. |
| Does the countdown predict a low? | The optional scenario projects a fictional decline to 70 mg/dL if the current slope continues. It is a scripted demonstration. |

See [forecast comparison eligibility](MEAL_FORECAST_FOLLOWUP.md#comparison-rules), [physiological model details](TWIN_INTEGRATION.md) and [benchmark methods and results](TWIN_FORECAST_BENCHMARK.md). GlucoTwin is a research prototype for synthetic demo use. The score and curves have no clinical validation.

## Demo fallback

- For a model outage, show the unavailable state and reopen a previously saved result. Check `docker compose logs --tail 80 ml-service spring` before trying again.
- If the venue is offline, load an image archive built from the revision being demonstrated. Keep the [screenshots](screenshots/) or a recorded demo available while the stack starts.
- If the short profiles lack their initial readings, inspect the publisher logs and rerun it using the [setup guide](SETUP_AND_TOOLS.md#troubleshooting).
