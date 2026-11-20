# Connected patient workspace

Updated 17 November 2026.

Daily meal records now connect this flow through a saved meal ID, explicit
carbohydrate input, physiological forecast and later observations. See
[Meal forecast follow-up](MEAL_FORECAST_FOLLOWUP.md) for the complete path.

The workspace has three steps. The selected patient and original meal remain in
the shared heading. Links support browser Back/Forward and direct navigation.
Changing steps preserves the meal and review drafts; changing patient starts a
separate record and clears the old patient's forecast view.

## 1. Meal & score

Open `/?patient=DEMO-001#meal-context`. Inspect the patient, enter a hypothetical
meal and run the existing event classifier. Its saved custom-meal result remains
separate from the original recorded-meal score shown in this step.

Use **Continue to glucose & twin** to follow the same patient's glucose history.
The patient worklist is available from **Browse patient worklist**, rather than
occupying the top of every working session.

## 2. Glucose & twin

Open `#phase-one-flow`. The recorded timeline and the 3D viewer share one selected
sample. The viewer opens by default in this step. Its organ colors remain natural.

Open **Glucose forecast at selected reading**, enter carbohydrate grams and an
optional walk, then choose **Run & save twin forecast**. Spring sends the observed
history through the selected timestamp to FastAPI and saves the returned result.

The returned forecast drives the same viewer. **Curve shown on the twin** selects
the baseline or meal/walk comparison. **Projected sample** selects the point shown
on the chart and body. **View selected projection in twin** brings the viewer into
view. Its source banner identifies the simulation, origin, horizon and glucose.
**Return twin to recorded reading** restores the observed sample without modifying
the stored forecast.

Saved forecasts load when the forecast tool is opened. **Open saved forecast**
restores the frozen result and its scenario inputs without performing another
model call. Historical origins remain explicit. Running again uses the currently
selected recorded reading. JSON export retains the complete server record.

Changing the selected reading, editing scenario inputs, losing the stream or
switching patients clears the active forecast preview. Errors never generate a
browser fallback. Saved-history failures have their own retry state.

The five scripted stories remain available below as an optional demonstration.
They do not enter the recorded history, forecast storage or outcome journal.

## 3. Follow-up

Use **Continue to follow-up** or `#workflow-section`. Review subsequent samples
against the saved original-meal attempt, add a review note and export that saved
result. An empty journal links back to meal scoring. Previous/next actions connect
all steps without resetting the working drafts.

## Boundaries

- Meal portion weight is not carbohydrate weight. The classifier's meal form
  does not silently supply nutrient grams to the physiological simulation.
- The event score, physiological curves and fictional scenarios have separate
  meanings and sources, even though they are part of one patient workflow.
- A body glow represents the selected value; it does not measure organ function.
- These changes connect existing calculations and views. They add no clinical
  accuracy evidence, treatment recommendations or live wearable integration.

## Verification

Run the browser workflow checks from `frontend/dashboard`:

```powershell
npx playwright test workspaceSimplification.spec.ts mealSimulator.spec.ts replayForecast.spec.ts workspaceScenarios.spec.ts visualPolish.spec.ts
npx playwright test workflow.spec.ts
npx playwright test --config playwright.twin.config.ts
npm run build
```

The first two commands use the synthetic preview API and explicitly labelled UI test
fixtures where needed. The twin config starts real Spring/FastAPI services and an
isolated in-memory H2 database. It verifies persistence, reopen without another
forecast, curve-to-body values, patient isolation, error recovery and the original
classifier. This is local integration verification, not a Docker deployment test.
