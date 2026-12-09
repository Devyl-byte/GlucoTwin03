import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Overview, Evidence, ValidationRoadmap } from "./site/SitePages";
import { useSiteLocation, type Destination } from "./site/location";
import "./site/site.css";
import { gsap, useGSAP, easeOut } from './motion/gsap';
import type { DashboardData, Prediction, Readiness } from "./types";
import PhaseOneFlow from "./workflow/PhaseOneFlow";
import MotionDashboard from "./motion/MotionDashboard";
import { recordedTimeline } from './anatomy/twinSignals';
import LandingExperience from './landing/LandingExperience';
import './site/integrated.css';
import ThemeToggle from './site/ThemeToggle';
import SectionLoadBoundary from './site/SectionLoadBoundary';
import './site/workspace.css';
import './anatomy/patientCockpit.css';
const TwinExperience = lazy(() => import('./anatomy/TwinExperience'));
const WorkspaceScenarios = lazy(() => import('./anatomy/WorkspaceScenarios'));
const MealSimulator = lazy(() => import('./meal/MealSimulator'));
const ResearchWorkflow = lazy(() => import('./workflow/ResearchWorkflow'));
const PatientWorklist = lazy(() => import('./workflow/PatientWorklist'));

const workspaceSections = [
  ['patient-record', 'Patient & meal'],
  ['phase-one-flow', 'Glucose history'],
  ['score-step', 'Score & factors'],
  ['workflow-section', 'Follow-up'],
  ['review-section', 'Review'],
] as const;

const API = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");
const initialPatientId = new URLSearchParams(window.location.search).get("patient") === "DEMO-002" ? "DEMO-002" : "DEMO-001";
const connectionUnavailable = "The patient service is unavailable. Try reconnecting in a moment.";
const demoSessionEnded = "Your demo session ended. Retry connection to start a fresh session.";

function CaseTrace({history}: {history: {minutes:number; glucose:number}[]}) {
  const low = Math.min(...history.map(point => point.glucose));
  const high = Math.max(...history.map(point => point.glucose));
  const first = history[0];
  const width = 168;
  const marks = history.map(({minutes, glucose}) => ({
    x: 4 + (width - 8) * (minutes - first.minutes) / -first.minutes,
    y: high === low ? 18 : 30 - 24 * (glucose - low) / (high - low),
  }));
  return <a href="#glucose-timeline" className="case-trace" aria-label={`View glucose timeline. ${first.minutes * -1} minutes before the meal to meal time, range ${low} to ${high} mg/dL.`}>
    <svg viewBox={`0 0 ${width} 36`} role="presentation"><path d="M0 32h168" className="trace-axis"/>
      <polyline points={marks.map(p => `${p.x},${p.y}`).join(' ')}/>
      {marks.map((p,i) => <circle key={history[i].minutes} cx={p.x} cy={p.y} r={i === marks.length-1 ? 3 : 1.9}/>)}
    </svg><span><b>−{Math.abs(first.minutes)} min</b><b>Meal</b></span>
  </a>;
}

function scrollToDestination(destination: Destination, anchor: string) {
  const target = document.getElementById(anchor);
  if (target && !['workspace', 'future', 'overview', 'evidence'].includes(anchor)) {
    for (let element: HTMLElement | null = target; element; element = element.parentElement) {
      if (element instanceof HTMLDetailsElement) element.open = true;
    }
    target.scrollIntoView({ block: 'start' });
    return;
  }
  window.scrollTo(0, 0);
  document.querySelector<HTMLElement>(`[data-destination="${destination}"] h1`)?.focus({ preventScroll: true });
}

function scheduleDestinationScroll(destination: Destination, anchor: string) {
  const previousFocus = document.activeElement;
  const frame = requestAnimationFrame(() => {
    if (document.activeElement === previousFocus) scrollToDestination(destination, anchor);
  });
  return () => cancelAnimationFrame(frame);
}

function App() {
  const site = useSiteLocation();
  const [futureVisited, setFutureVisited] = useState(site.destination === "future");
  const [workspaceVisited, setWorkspaceVisited] = useState(site.destination === 'workspace');
  const [worklistOpen, setWorklistOpen] = useState(false);
  const [patientId, setPatientId] = useState(initialPatientId);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [connectionError, setConnectionError] = useState("");
  const [sessionRevision, setSessionRevision] = useState(0);
  const [actionError, setActionError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState("");
  const [newAttemptRevision, setNewAttemptRevision] = useState(0);
  const [readiness, setReadiness] = useState<Readiness | null>(null);
  const activePatient = useRef(patientId);
  const loadVersion = useRef(0);
  const publicSession = useRef(false);
  const sessionExpired = useRef(false);
  const restartingSession = useRef(false);
  const workspaceHeading = useCallback((element: HTMLHeadingElement | null) => {
    if (!element || site.destination !== 'workspace') return;
    // The workspace heading commits after the deferred modules finish loading.
    return scheduleDestinationScroll('workspace', site.anchor);
  }, [site.destination, site.anchor]);
  function selectPatient(id: string) { const url = new URL(location.href); url.searchParams.set('patient',id); history.replaceState(null,'',url); if (id === activePatient.current) return; activePatient.current = id; setData(null); setReadiness(null); setLoading(true); setConnectionError(''); setActionError(''); setRefreshing(false); setNotice(''); setPatientId(id); }

  useEffect(() => { selectPatient(site.patient); }, [site.patient]);
  useEffect(() => {
    if (site.destination === 'future') setFutureVisited(true);
    if (site.destination === 'workspace') {
      setWorkspaceVisited(true);
      return;
    }
    return scheduleDestinationScroll(site.destination, site.anchor);
  }, [site.destination, site.anchor]);
  useGSAP(() => {
    const media = gsap.matchMedia();
    media.add('(prefers-reduced-motion: no-preference)', () => {
      const elements = document.querySelectorAll(`[data-destination="${site.destination}"] .intro-hero, [data-destination="${site.destination}"] .intro-product, [data-destination="${site.destination}"] .destination-heading`);
      if (elements.length) gsap.from(elements,{opacity:0,y:12,duration:.25,stagger:.05,ease:easeOut,clearProps:'opacity,transform'});
    });
    return () => media.revert();
  }, { dependencies:[site.destination], revertOnUpdate:true });

  const load = useCallback(async (restartSession = false) => {
    if (restartingSession.current) return;
    if (restartSession) restartingSession.current = true;
    const version = ++loadVersion.current;
    try {
      const headers = publicSession.current && !restartSession ? { "X-GlucoTwin-Demo-Session": "existing" } : undefined;
      const response = await fetch(`${API}/api/patients/${patientId}`, { cache: "no-store", headers, signal: AbortSignal.timeout(6500) });
      if (activePatient.current !== patientId || version !== loadVersion.current) return;
      if (!response.ok) {
        sessionExpired.current ||= response.status === 401 && publicSession.current;
        setConnectionError(sessionExpired.current ? demoSessionEnded : connectionUnavailable);
        setLoading(false);
        return;
      }
      const body = (await response.json()) as DashboardData;
      if (activePatient.current !== patientId || version !== loadVersion.current) return;
      if (sessionExpired.current && restartSession) {
        sessionExpired.current = false;
        setReadiness(null);
        setActionError("");
        setNotice("");
        setSessionRevision(value => value + 1);
      }
      publicSession.current = body.publicDemoSession === true;
      setData(body);
      setConnectionError("");
      setLoading(false);
    } catch {
      if (activePatient.current !== patientId || version !== loadVersion.current) return;
      setConnectionError(sessionExpired.current ? demoSessionEnded : connectionUnavailable);
      setLoading(false);
    } finally {
      if (restartSession) restartingSession.current = false;
    }
  }, [patientId]);

  useEffect(() => {
    let stopped = false; let timer: number;
    const poll = async () => { await load(); if (!stopped) timer = window.setTimeout(() => void poll(), 2500); };
    void poll();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [load]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const enoughHistory = readiness?.historyReady === true && !connectionError;

  async function scoreCurrentMeal() {
    if (refreshing || !enoughHistory) return;
    setRefreshing(true);
    setActionError("");
    setNotice("");
    try {
      const response = await fetch(`${API}/api/patients/${patientId}/refresh`, { method: "POST", signal: AbortSignal.timeout(15000) });
      const result = (await response.json()) as Prediction & { error?: string };
      if (activePatient.current !== patientId) return;
      if (!response.ok && result.status !== "unavailable") throw new Error(result.error || "The score request failed. Retry after checking the services.");
      await load();
      if (activePatient.current !== patientId) return;
      setNewAttemptRevision(value => value + 1);
      setNotice(result.status === "available" ? "Model score updated." : result.status === "insufficient_data" ? "More CGM history is needed before scoring." : "The model score is unavailable. No score was substituted.");
    } catch (error) {
      if (activePatient.current !== patientId) return;
      setActionError(error instanceof Error ? error.message : "The score request failed.");
    } finally {
      if (activePatient.current === patientId) setRefreshing(false);
    }
  }

  const prediction = data?.prediction;
  const score = prediction?.status === "available" && prediction.model_score !== null ? prediction.model_score : null;

  const preMealSamples = data ? recordedTimeline(data.cgmHistory, data.currentMeal.baselineAt).points.filter(point => point.minutes <= 0) : [];
  const baseline = preMealSamples.find(point => point.minutes === 0);

  return (
    <MotionDashboard>
      <a className="skip-link" href="#main-content" onClick={event => { event.preventDefault(); document.querySelector<HTMLElement>(`[data-destination="${site.destination}"] h1`)?.focus(); }}>Skip to content</a>
      <header className="topbar site-topbar">
        <a className="brand" href="#overview" aria-label="GlucoTwin dashboard home"><img className="brand-symbol" src="/images/glucotwin-mark.svg" alt="" width="42" height="42" /><span>Gluco<span className="brand-light">Twin</span><small>Patient research workspace</small></span></a>
        <nav className="site-nav" aria-label="Main navigation">{([['overview','Overview'],['workspace','Patient workspace'],['evidence','Evidence'],['future','Future lab']] as const).map(([id,label]) => <a key={id} href={`#${id}`} aria-current={site.destination === id ? 'page' : undefined}>{label}</a>)}</nav>
        <ThemeToggle />
        <div className="topbar-right"><span className="prototype-tag">SYNTHETIC RESEARCH PROTOTYPE</span><span className={`connection-dot ${connectionError ? 'connection-offline' : ''}`}><i /> {connectionError ? 'API disconnected' : loading ? 'Connecting to API' : 'API connected'}</span></div>
      </header>

      <div id="main-content" tabIndex={-1} />
      {site.destination === 'workspace' && <details className="case-use-note"><summary>Synthetic patient <span aria-hidden="true">·</span> Research use only</summary>
        <p>Synthetic patient and CGM data. Uncalibrated model score. No diagnosis, dosing, or emergency use.</p></details>}
      {site.destination !== 'overview' && site.destination !== 'workspace' && <section className="safety-banner" role="note">
        <strong>Research use only</strong><span>Synthetic patient and CGM data. Uncalibrated model score. No diagnosis, dosing, or emergency use.</span>
      </section>}

      {data && connectionError && ['workspace', 'future'].includes(site.destination) && <div className="connection-warning" role="alert">{connectionError} {connectionError !== demoSessionEnded && 'The dashboard is showing the last loaded record. Changes are paused and your review draft is preserved.'} <button className="button button-secondary" onClick={() => void load(true)}>Retry connection</button></div>}

      <div data-destination="overview" hidden={site.destination !== 'overview'}>{site.destination === 'overview' && <LandingExperience />}<Overview /></div>
      <div data-destination="evidence" hidden={site.destination !== 'evidence'}><Evidence /></div>
      <div id="workspace" data-destination="workspace" hidden={site.destination !== 'workspace'}>
        {!workspaceVisited ? null : loading ? <div className="destination-loading" role="status">Loading the synthetic patient…<div className="skeleton panel-skeleton" /></div> : !data || !prediction ? <section className="error-panel" role="alert"><h1 ref={workspaceHeading} tabIndex={-1}>Patient data is unavailable</h1><p>{connectionError}</p><button className="button button-primary" onClick={() => void load(true)}>Retry connection</button></section> : <SectionLoadBoundary key={sessionRevision}><Suspense fallback={<p role="status">Preparing the patient workspace…</p>}>
      <section id="patient-record" className="page-heading workspace-case-heading">
        <header className="case-title">
          <div><p className="case-overline">Patient workspace</p>
            <h1 ref={workspaceHeading} tabIndex={-1}>Patient {patientId.replace('DEMO-', '')}</h1>
            <p className="case-identity">{data.patient.ageYears} years <span aria-hidden="true">/</span> {data.patient.sex}</p>
          </div>
          <label className="case-switcher"><span className="sr-only">Synthetic scenario</span>
            <span aria-hidden="true">Switch patient ↓</span>
            <select id="patient-select" aria-label="Synthetic scenario" value={patientId} onChange={event => selectPatient(event.target.value)}><option value="DEMO-001">Patient 001 · lower-score case</option><option value="DEMO-002">Patient 002 · high-score case</option></select>
          </label>
        </header>
        <div className="case-plate">
          <div className="case-baseline">
            <span>Glucose at the meal</span>
            <strong>{baseline?.glucose ?? '—'}<small>mg/dL</small></strong>
            {baseline ? <time dateTime={baseline.observedAt}>{new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'UTC'}).format(new Date(baseline.observedAt))} UTC</time> : <span>Reading unavailable</span>}
            {baseline && preMealSamples.length > 1 && <CaseTrace history={preMealSamples} />}
          </div>
          <a className="case-atlas-link" href="#patient-twin" aria-label="Open 3D anatomy" onClick={() => {
            const viewer = document.querySelector<HTMLDetailsElement>('#patient-twin');
            if (viewer) viewer.open = true;
          }}>
            <img src="/images/twin-portrait.webp" alt="" width="540" height="770" />
            <span>3D anatomy ↗</span>
          </a>
        </div>
        <div className="case-meal"><div><span className="case-overline">Recorded meal</span><p>{data.currentMeal.description.replace(/(\d)\s+(g|mg|ml|kg)\b/gi, '$1\u00a0$2')}</p></div>
          <a className="case-next" href={data.journal?.predictionId ? '#review-section' : '#score-step'}>{data.journal?.predictionId ? 'Review saved result' : 'Open scoring'} <span aria-hidden="true">→</span></a>
        </div>
      </section>

      <nav className="workspace-nav workflow-path" aria-label="Dashboard sections">
        {workspaceSections.map(([id, label]) => <a key={id} href={`#${id}`} aria-current={site.anchor === id ? 'location' : undefined}>{label}</a>)}
        <label className="case-jump">Jump to section<select value="" onChange={event => {
          const id = event.target.value;
          if (!id) return;
          window.location.hash = id;
          scrollToDestination('workspace', id);
          const heading = document.getElementById(id)?.querySelector<HTMLElement>('h1,h2');
          if (heading) {
            heading.tabIndex = -1;
            heading.focus({ preventScroll: true });
          }
        }}><option value="">Choose a section</option>{workspaceSections.map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      </nav>
      <section id="phase-one-flow" className="cockpit-history-panel" aria-label="Glucose history">
        {workspaceVisited && <TwinExperience key={data.patient.patientId + (data.currentMeal.baselineAt || '')} data={data} api={`${API}/api`} fixedPhase="recorded" active={site.destination === 'workspace'} workspaceCompact cockpit />}
        <PhaseOneFlow key={patientId} api={`${API}/api`} patientId={patientId} revision={`${data.journal?.predictionId || ''}-${data.journal?.outcome.receivedSamples || 0}-${data.journal?.reviewState || ''}`} connected={!connectionError} onReadiness={setReadiness} onScore={() => void scoreCurrentMeal()} scoring={refreshing} linkToScore compact simplified />
      </section>
      <section className="workspace-mode" aria-label="Data source and service status"><strong>{prediction.reason === 'module_preview_no_model' || data.patient.displayName.startsWith('PREVIEW ONLY') ? 'PREVIEW · synthetic case · scoring unavailable' : data.publicDemoSession ? 'YOUR SYNTHETIC DEMO SESSION' : 'SYNTHETIC RESEARCH DEMO'}</strong><div className="workspace-services"><span>{connectionError ? 'Patient API disconnected' : 'Patient API connected'}</span><span>{connectionError || !readiness ? 'Model status unconfirmed' : readiness.model.status === 'ready' ? 'Model ready' : 'Model unavailable'}</span></div></section>
      <details className="workspace-disclosure workspace-worklist" open={worklistOpen} onToggle={event => setWorklistOpen(event.currentTarget.open)}>
        <summary>Browse synthetic patients</summary>
        {site.destination === 'workspace' && worklistOpen && <SectionLoadBoundary><Suspense fallback={<p role="status">Loading patient worklist…</p>}><PatientWorklist api={`${API}/api`} patientId={patientId} revision={newAttemptRevision} onSelect={selectPatient} /></Suspense></SectionLoadBoundary>}
      </details>
      <details className="panel context-panel"><summary>Full synthetic patient record</summary>
        <div className="panel-heading"><div><p className="eyebrow">STATIC SYNTHETIC RECORD</p><h2>Patient context</h2></div><span className="record-tag">Fictional demo profile</span></div>
        <div className="context-grid">
          <Metric label="Age" value={`${data.patient.ageYears} years`} />
          <Metric label="Sex" value={capitalize(data.patient.sex)} />
          <Metric label="Type 2 diabetes" value={`${data.patient.diabetesDurationYears} years`} />
          <Metric label="HbA1c" value={`${data.patient.hba1cPercent.toFixed(1)}%`} />
          <Metric label="BMI" value={`${data.patient.bmiKgM2.toFixed(1)} kg/m²`} />
          <Metric label="Fasting glucose" value={`${data.patient.fastingPlasmaGlucoseMgDl.toFixed(0)} mg/dL`} />
          <Metric label="Recorded medication" value={data.patient.medications.join(", ")} />
          <Metric label="Meal context" value={data.currentMeal.description} wide />
        </div>
      </details>

      <div className="workspace-analysis-grid">
      <section id="score-step" className="score-step"><div className="step-heading"><p className="section-label">03 / Score &amp; factors</p><h2>Score and factors</h2></div>
      <div className="workspace-score-grid"><div className="workspace-score-decision"><section className="summary-grid score-summary-grid" aria-label="Current patient and prediction summary">
        <article className="summary-card score-card">
          <div className="score-card-head"><p className="card-label">ORIGINAL RECORDED MEAL SCORE</p><span className={`status-pill status-${prediction.status}`}>{statusLabel(prediction.status)}</span></div>
          <div className="score-reading">{score === null ? "—" : score.toFixed(3)}</div>
          {score !== null && <div className="score-signal" aria-label={`Uncalibrated model score ${score.toFixed(3)} on a zero-to-one scale; research threshold 0.50`}><div className="score-track"><span style={{ transform: `scaleX(${Math.max(0, Math.min(1, score))})` }} /></div><small>0.50 threshold</small></div>}
          <p className="workspace-event-target">Event: ≥180 mg/dL or a rise ≥40 mg/dL from meal-time baseline.</p><p className="card-foot">Uncalibrated score · next {prediction.horizon_minutes || 120} minutes</p><p className="score-uncertainty">Uncertainty interval: not estimated. <a href="#evidence">Review model evidence</a></p>
          {data.journal?.inputChanged && <p className="score-saved-note">Saved result: current inputs differ. Resolve history issues and request a new score.</p>}
        </article>

      </section>

      <section className="score-action-panel" aria-label="Score and save this meal"><div>
          <p className="workspace-readiness" role="status">{connectionError ? 'API disconnected · changes paused' : readiness ? `${readiness.receivedExpectedSamples}/${readiness.expectedSamples} input samples · ${readiness.historyReady ? 'History ready' : 'History needs attention'} · ${readiness.model.status === 'ready' ? 'Model ready' : 'Model unavailable'}` : 'Checking history and model readiness…'}</p>
          <button className="button button-primary score-button" onClick={() => void scoreCurrentMeal()} disabled={refreshing || !enoughHistory} aria-describedby="score-help">{refreshing && <span className="scoring-indicator" aria-hidden="true" />}{refreshing ? "Scoring…" : score !== null ? "Score & save new attempt" : "Score & save meal"}</button>
          <p id="score-help" className="button-help">{!readiness ? 'Waiting for the backend readiness check.' : !enoughHistory ? 'Requires all nine correctly timed readings and a connected API. See History readiness above for details.' : <>Saves the score for the recorded meal. <a href="#meal-context">Try a different meal</a> in the experiment below.</>}</p>
          {notice && <p className="sr-live" role="status" aria-live="polite">{notice}</p>}
          {actionError && <p className="action-error" role="alert">{actionError}</p>}
      </div></section></div>
      <section className="content-grid">
        <article id="prediction-section" className="panel prediction-panel">
          <div className="panel-heading"><div><p className="eyebrow">MODEL OUTPUT</p><h2>Leading factors</h2></div></div><details className="workspace-model-details"><summary>Model details</summary><span className="model-version">{modelStatusText(prediction)}</span></details>
          {score !== null ? <>
            <p className="explanation-note">Model associations ordered by contribution; these are not causal effects.</p>
            {prediction.top_factors?.length ? <ul className="factor-list">{prediction.top_factors.map((factor, index) => <li key={`${factor.feature}-${index}`}><span className={`factor-direction ${factor.direction}`} aria-hidden="true">{factor.direction === "up" ? "+" : "−"}</span><span className="factor-name" title={humanize(factor.feature)}>{humanize(factor.feature)}</span><span className="factor-effect">{factor.direction === "up" ? "Raises" : "Lowers"} score</span><div className="factor-bar" aria-hidden="true"><span className={factor.direction} style={{width:`${Math.min(100,Math.abs(factor.contribution)/Math.max(...prediction.top_factors.map(item=>Math.abs(item.contribution)),.0001)*100)}%`}} /></div></li>)}</ul> : <div className="empty-inline">No factor contributions were returned.</div>}
            <div className="threshold-note">{prediction.predicted_event ? "Above" : "Below"} the model’s 0.50 research threshold. This is not a treatment recommendation.</div>
          </> : <div className={`prediction-state state-${prediction.status}`} aria-live="polite">
            <strong>{prediction.status === "unavailable" ? "Score unavailable" : prediction.status === "insufficient_data" ? "More history needed" : "No score requested"}</strong>
            <p>{prediction.status === "unavailable" ? "The model service did not return a score. No estimate has been substituted." : prediction.status === "insufficient_data" ? "The model needs the full two-hour CGM history before it can score this meal." : "Request a model score after the synthetic CGM replay has arrived."}</p>
          </div>}
        </article>
      </section></div>

      </section></div>
      <div id="workflow-section"><ResearchWorkflow key={data.patient.patientId} api={`${API}/api`} patientId={data.patient.patientId} refreshKey={data.journal?.predictionId || ''} newAttemptRevision={newAttemptRevision} onSaved={load} connected={!connectionError} currentData={data} /></div>
      <section className="workspace-experiments" aria-label="Optional research experiments">
        <MealSimulator key={`meal-form-${patientId}-${data.currentMeal.baselineAt}`} data={data} api={`${API}/api`} ready={enoughHistory} active={site.destination==='workspace'} />
        <WorkspaceScenarios key={`scenarios-${patientId}`} data={data} api={`${API}/api`} active={site.destination==='workspace'} />
      </section>


      </Suspense></SectionLoadBoundary>}
      </div>
      <div id="future" data-destination="future" hidden={site.destination !== 'future'}>
        <header className="destination-heading"><p className="section-label">Future lab · simulated</p><h1 tabIndex={-1}>Explore a possible future interface</h1><p>Scripted glucose stories demonstrate interaction ideas. These curves are fictional and do not predict the effect of a meal or treatment.</p></header>
        {futureVisited && data ? <SectionLoadBoundary key={sessionRevision}><Suspense fallback={<p role="status">Preparing the scenario explorer…</p>}><TwinExperience key={patientId} data={data} api={`${API}/api`} fixedPhase="vision" active={site.destination === 'future'} /></Suspense></SectionLoadBoundary> : <div className="error-panel"><p>{loading ? 'Loading a synthetic meal baseline…' : 'A patient record is needed to start the scenarios.'}</p>{!loading && <button className="button button-secondary" onClick={() => void load(true)}>Retry patient connection</button>}</div>}
        <ValidationRoadmap />
      </div>
      <footer className="page-footer"><span>GlucoTwin · Working research prototype</span><span>Model score is uncalibrated. No diagnosis, dosing, or emergency use.</span></footer>
    </MotionDashboard>
  );
}

function Metric({ label, value, wide = false }: { label: string; value: string; wide?: boolean }) {
  return <div className={`metric${wide ? " metric-wide" : ""}`}><span>{label}</span><strong>{value}</strong></div>;
}
function statusLabel(status: string) {
  if (status === "available") return "Available";
  if (status === "unavailable") return "Unavailable";
  if (status === "insufficient_data") return "Needs history";
  return "Pending";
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
function capitalize(text: string) { return text.charAt(0).toUpperCase() + text.slice(1); }

export default App;
