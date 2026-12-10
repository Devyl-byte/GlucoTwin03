import type { MouseEvent, Ref } from 'react';
import { recordedTimeline, type TwinPoint } from '../anatomy/twinSignals';
import type { DashboardData } from '../types';

const mealTime = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC',
});

function GlucoseTrace({ points }: { points: TwinPoint[] }) {
  if (!points.length) return <p className="case-no-trace">No recorded glucose samples are available for this window.</p>;
  const values = points.map(point => point.glucose);
  const bottom = Math.floor(Math.min(...values) / 10) * 10;
  const top = Math.max(bottom + 20, Math.ceil(Math.max(...values) / 10) * 10);
  const marks = points.map(({ minutes, glucose }) => ({
    x: 4 + 472 * (minutes + 120) / 120,
    y: 6 + 76 * (top - glucose) / (top - bottom),
  }));
  const line = marks.map((point, index) => {
    const start = index === 0 || points[index].minutes - points[index - 1].minutes > 15;
    return `${start ? 'M' : 'L'}${point.x} ${point.y}`;
  }).join(' ');
  return <a className="case-chart" href="#glucose-timeline" aria-label={`View glucose timeline. ${points.length} recorded samples, range ${Math.min(...values)} to ${Math.max(...values)} mg/dL in the two hours up to the meal.`}>
    <div className="case-chart-meta"><span>Recorded glucose</span><span>mg/dL</span></div>
    <div className="case-chart-frame" aria-hidden="true">
      <div className="case-chart-scale"><span>{top}</span><span>{(bottom + top) / 2}</span><span>{bottom}</span></div>
      <svg viewBox="0 0 480 88" preserveAspectRatio="none">
        {[6, 44, 82].map(y => <line key={y} x1="0" x2="480" y1={y} y2={y} className="case-chart-grid" />)}
        <path d={line} />
        {marks.map((mark, i) => <circle key={points[i].observedAt} cx={mark.x} cy={mark.y} r={i === marks.length - 1 ? 3.4 : 2.4} />)}
      </svg>
    </div>
    <div className="case-chart-times" aria-hidden="true"><span>−2 h</span><span>−1 h</span><span>Meal</span></div>
  </a>;
}

function openDisclosure(event: MouseEvent<HTMLAnchorElement>) {
  const section = document.getElementById(event.currentTarget.hash.slice(1));
  if (section instanceof HTMLDetailsElement) section.open = true;
}

type Props = { data: DashboardData; headingRef: Ref<HTMLHeadingElement>; onPatient: (id: string) => void };

export default function CaseSummary({ data, headingRef, onPatient }: Props) {
  const { patient, currentMeal, journal } = data;
  const history = recordedTimeline(data.cgmHistory, currentMeal.baselineAt);
  const samples = history.points.filter(point => point.minutes <= 0);
  const baseline = samples.find(point => point.minutes === 0);
  const hasResult = Boolean(journal?.predictionId);
  return <section id="patient-record" className="workspace-case-heading" aria-labelledby="case-patient-heading">
    <header className="case-title">
      <div><h1 ref={headingRef} id="case-patient-heading" tabIndex={-1}>Patient {patient.patientId.replace('DEMO-', '')}</h1>
        <div className="case-identity">
          <span>{patient.ageYears} years · <span className="case-sex">{patient.sex}</span></span>
          <span>Type 2 diabetes · {patient.diabetesDurationYears} years</span>
          <a href="#patient-context" onClick={openDisclosure}>Full patient record</a>
        </div>
      </div>
      <label className="case-switcher">Switch patient
        <select id="patient-select" aria-label="Synthetic scenario" value={patient.patientId} onChange={event => onPatient(event.target.value)}>
          <option value="DEMO-001">Patient 001</option><option value="DEMO-002">Patient 002</option>
          {patient.patientId === "WEEK-001" && <option value="WEEK-001">Seven-day patient</option>}
        </select>
      </label>
    </header>
    <div className="case-sheet">
      <section className="case-observation" aria-labelledby="case-glucose-heading">
        <div className="case-reading-head"><h2 id="case-glucose-heading">Glucose at the meal</h2>
          {baseline && <time dateTime={baseline.observedAt}>{mealTime.format(new Date(baseline.observedAt))} UTC</time>}
        </div>
        <div className="case-baseline">{baseline ? <><strong>{baseline.glucose}</strong><span>mg/dL</span></> : <span>Reading unavailable</span>}</div>
        {history.issue ? <p className="case-no-trace">{history.issue}</p> : <GlucoseTrace points={samples} />}
      </section>
      <div className="case-context">
        <section className="case-meal" aria-labelledby="case-meal-heading"><h2 id="case-meal-heading">Recorded meal</h2>
          <p>{currentMeal.description.replace(/(\d)\s+(g|mg|ml|kg)\b/gi, '$1\u00a0$2')}</p>
          <a className="case-next" href={hasResult ? '#review-section' : '#score-step'}>{hasResult ? 'Review saved result' : 'Open scoring'}</a>
        </section>
        <a href="#patient-twin" className="case-anatomy" aria-label="Open 3D anatomy" onClick={openDisclosure}>
          <img src="/images/twin-portrait.webp" alt="" width="540" height="770" />
          <span><strong>3D anatomy</strong><small>Open the cutaway</small></span>
        </a>
      </div>
    </div>
  </section>;
}
