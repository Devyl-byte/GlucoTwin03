import type { DashboardData, Prediction, Readiness } from '../types';
import MealReviewHeading from './MealReviewHeading';

type Props = {
  data: DashboardData; readiness: Readiness | null; connected: boolean; busy: boolean;
  notice: string; error: string; onScore: () => void;
};

export default function MealScore({ data, readiness, connected, busy, notice, error, onScore }: Props) {
  const prediction = data.prediction;
  const score = prediction.status === 'available' ? prediction.model_score : null;
  const threshold = prediction.threshold;
  const ready = connected && readiness?.historyReady === true;
  const factors = prediction.top_factors || [];
  const status = { available: 'Available', unavailable: 'Unavailable', insufficient_data: 'Needs history' }[prediction.status] || 'Pending';
  return <section id="score-step" className="meal-review-screen clinical-score" aria-labelledby="meal-score-title">
    <MealReviewHeading screen="scoring" patientId={data.patient.patientId} baselineAt={data.currentMeal.baselineAt} />
    <div className="meal-score-sheet">
      <div className="meal-score-decision">
        <section className="meal-score-result" aria-label="Current patient and prediction summary">
          <div className="meal-result-heading"><h3>Recorded meal score</h3><span className="meal-state">{status}</span></div>
          <div className="clinical-score-value"><strong className="score-reading">{score === null ? '—' : score.toFixed(3)}</strong>{score !== null && <span>on a 0–1 scale</span>}</div>
          {score !== null && <div className="meal-score-scale">
            <div className="meal-scale-track" aria-hidden="true">
              <i style={{width: `${Math.max(0,Math.min(1,score))*100}%`}} />
              {threshold !== null && <b style={{left: `${threshold*100}%`}} />}
            </div>
            <div className="meal-scale-key"><span>0</span>{threshold !== null && <span>{threshold.toFixed(2)} research threshold</span>}<span>1</span></div>
          </div>}
          <p className="meal-score-interpretation">{score !== null && prediction.predicted_event !== null && threshold !== null
            ? (prediction.predicted_event ? 'At or above the research threshold.' : 'Below the research threshold.')
            : score === null ? 'No model estimate is available for this meal.' : 'Model estimate for the recorded meal.'}</p>
          <p>Uncalibrated model output for the next {prediction.horizon_minutes || 120} minutes. The score is not a percentage chance.</p>
          <details className="meal-definition"><summary>What counts as an event?</summary><p>Glucose reaches 180 mg/dL or rises by 40 mg/dL from the meal-time reading. No uncertainty interval is available. <a href="#evidence">Review model evidence</a></p></details>
          {data.journal?.inputChanged && <p className="workflow-caution">Inputs have changed since this result was saved. Check the glucose history before scoring again.</p>}
        </section>
        <section className="score-action-panel meal-score-action" aria-label="Score and save this meal">
          <p role="status">{!connected ? 'Patient API disconnected · changes paused' : !readiness ? 'Checking inputs and model…' :
            `${readiness.receivedExpectedSamples} of ${readiness.expectedSamples} input times received · ${!readiness.historyReady ? 'History needs attention' : readiness.model.status === 'ready' ? 'Model ready' : 'Model unavailable'}`}</p>
          <button className="button button-primary score-button" disabled={busy || !ready} onClick={onScore} aria-describedby="score-help">{busy ? 'Scoring…' : score === null ? 'Score & save meal' : 'Score & save new attempt'}</button>
          <p id="score-help">{ready ? <>Saves an attempt for the recorded meal. <a href="#meal-context">Try a different meal</a></> : <a href="#phase-one-flow">Check glucose history and service status</a>}</p>
          {notice && <p role="status">{notice}</p>}{error && <p className="action-error" role="alert">{error}</p>}
        </section>
      </div>
      <section id="prediction-section" className="meal-factors" aria-labelledby="factors-title">
        <h3 id="factors-title">Leading factors</h3>
        {score !== null && factors.length > 0 ? <>
          <p>Largest contributions first. Each row shows how an input moved this score.</p>
          <ol className="meal-factor-rows">{factors.map((factor,i) => <li key={`${factor.feature}-${i}`}>
            <span>{humanize(factor.feature)}</span><strong>{factor.direction === 'up' ? 'Raises' : 'Lowers'} score</strong>
          </li>)}</ol>
          <p>These associations do not establish cause.</p>
        </> : <p>{score !== null ? 'The model returned no factor contributions.' : 'Factors appear when the model returns a score.'}</p>}
        <details className="meal-definition workspace-model-details"><summary>Model details</summary><p>{modelStatusText(prediction)}</p></details>
      </section>
    </div>
  </section>;
}

function modelStatusText(prediction: Prediction) {
  if (prediction.model_version) return prediction.model_version;
  if (prediction.status === "unavailable") return "ML service unavailable";
  if (prediction.status === "insufficient_data") return "Incomplete CGM history";
  return "No score requested";
}
function humanize(name: string) {
  const labels: Record<string,string> = { glucose_change_prev_15_min_mg_dl: 'Glucose change over 15 minutes', glucose_change_prev_30_min_mg_dl: 'Glucose change over 30 minutes', glucose_change_prev_120_min_mg_dl: 'Glucose change over two hours', minutes_since_previous_meal: 'Time since the previous meal', has_recorded_non_insulin_medication_at_meal: 'Recorded non-insulin medication at the meal' };
  if (labels[name]) return labels[name];
  return name.replace(/^missingindicator_/, "Missing: ").replaceAll("_", " ").replace(/\bmg dl\b/g, "mg/dL").replace(/\bcsii\b/gi, "CSII").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
