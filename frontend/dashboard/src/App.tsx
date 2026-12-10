import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Overview, Evidence, ValidationRoadmap } from "./site/SitePages";
import { useSiteLocation, locationPatient, type Destination } from "./site/location";
import "./site/site.css";
import { gsap, useGSAP, easeOut } from './motion/gsap';
import type { DashboardData, Prediction, Readiness } from "./types";
import PhaseOneFlow from "./workflow/PhaseOneFlow";
import MotionDashboard from "./motion/MotionDashboard";
import CaseSummary from './site/CaseSummary';
import MealScore from './workflow/MealScore';
import './workflow/mealReview.css';
import LandingExperience from './landing/LandingExperience';
import './site/integrated.css';
import ThemeToggle from './site/ThemeToggle';
import SectionLoadBoundary from './site/SectionLoadBoundary';
import './site/workspace.css';
import PatientWeek from './workflow/PatientWeek';
import MealRecords, {type MealDraft,type MealRecord} from './meal/MealRecords';
import ForecastFollowUp from './workflow/ForecastFollowUp';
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
const initialPatientId = locationPatient();
const connectionUnavailable = "The patient service is unavailable. Try reconnecting in a moment.";
const demoSessionEnded = "Your demo session ended. Retry connection to start a fresh session.";

function openAnchoredDetails(target: HTMLElement | null) {
  for (let element = target; element; element = element.parentElement) {
    if (element instanceof HTMLDetailsElement) element.open = true;
  }
}

function scrollToDestination(destination: Destination, anchor: string) {
  const target = document.getElementById(anchor);
  if (target && !['workspace', 'future', 'overview', 'evidence'].includes(anchor)) {
    openAnchoredDetails(target);
    target.scrollIntoView({ block: 'start' });
    return;
  }
  window.scrollTo(0, 0);
  document.querySelector<HTMLElement>(`[data-destination="${destination}"] h1`)?.focus({ preventScroll: true });
}

function scheduleDestinationScroll(destination: Destination, anchor: string) {
  const previousFocus = document.activeElement;
  const frame = requestAnimationFrame(() => {
    openAnchoredDetails(document.getElementById(anchor));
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
  const [mealDraft,setMealDraft]=useState<MealDraft|null>(null);
  const [linkedMeal,setLinkedMeal]=useState<MealRecord|null>(null);
  const [activeForecastId,setActiveForecastId]=useState<string|null>(null);
  useEffect(()=>{setMealDraft(null);setLinkedMeal(null);setActiveForecastId(null);},[patientId]);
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

  return (
    <MotionDashboard>
      <a className="skip-link" href="#main-content" onClick={event => { event.preventDefault(); document.querySelector<HTMLElement>(`[data-destination="${site.destination}"] h1`)?.focus(); }}>Skip to content</a>
      <header className="topbar site-topbar">
        <a className="brand" href="#workspace" aria-label="GlucoTwin dashboard home"><img className="brand-symbol" src="/images/glucotwin-mark.svg" alt="" width="42" height="42" /><span>Gluco<span className="brand-light">Twin</span><small>Patient research workspace</small></span></a>
        <nav className="site-nav" aria-label="Main navigation">{([['workspace','Patient workspace'],['overview','Overview'],['evidence','Evidence'],['future','Future lab']] as const).map(([id,label]) => <a key={id} href={`#${id}`} aria-current={site.destination === id ? 'page' : undefined}>{label}</a>)}</nav>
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
      <CaseSummary data={data} headingRef={workspaceHeading} onPatient={selectPatient} />

      <nav className="workspace-nav workflow-path" aria-label="Dashboard sections">
        {workspaceSections.map(([id, label]) => <a key={id} href={`#${id}`} aria-current={(site.anchor || 'patient-record') === id || (site.anchor === 'workspace' && id === 'patient-record') ? 'location' : undefined}>{label}</a>)}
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
      {patientId === 'WEEK-001' ? <PatientWeek api={API+'/api'} onSelect={meal=>{setLinkedMeal(meal);setActiveForecastId(null);location.hash='twin-forecast';}}/>
        : !data.publicDemoSession && prediction.reason !== 'module_preview_no_model' && <a href="?patient=WEEK-001#patient-week">Explore the seven-day personalization replay</a>}
      <section id="phase-one-flow" className="cockpit-history-panel" aria-label="Glucose history">
        {workspaceVisited && <TwinExperience key={data.patient.patientId + (data.currentMeal.baselineAt || '')} data={data} api={`${API}/api`} fixedPhase="recorded" active={site.destination === 'workspace'} workspaceCompact cockpit linkedMeal={linkedMeal?.patientId===patientId?linkedMeal:null} onClearMeal={()=>setLinkedMeal(null)} onForecastSelected={setActiveForecastId} />}
        <PhaseOneFlow key={patientId} api={`${API}/api`} patientId={patientId} revision={`${data.journal?.predictionId || ''}-${data.journal?.outcome.receivedSamples || 0}-${data.journal?.reviewState || ''}`} connected={!connectionError} onReadiness={setReadiness} onScore={() => void scoreCurrentMeal()} scoring={refreshing} linkToScore compact simplified />
      </section>
      <section className="workspace-mode" aria-label="Data source and service status"><strong>{prediction.reason === 'module_preview_no_model' || data.patient.displayName.startsWith('PREVIEW ONLY') ? 'PREVIEW · synthetic case · scoring unavailable' : data.publicDemoSession ? 'YOUR SYNTHETIC DEMO SESSION' : 'SYNTHETIC RESEARCH DEMO'}</strong><div className="workspace-services"><span>{connectionError ? 'Patient API disconnected' : 'Patient API connected'}</span><span>{connectionError || !readiness ? 'Model status unconfirmed' : readiness.model.status === 'ready' ? 'Model ready' : 'Model unavailable'}</span></div></section>
      <details className="workspace-disclosure workspace-worklist" open={worklistOpen} onToggle={event => setWorklistOpen(event.currentTarget.open)}>
        <summary>Browse synthetic patients</summary>
        {site.destination === 'workspace' && worklistOpen && <SectionLoadBoundary><Suspense fallback={<p role="status">Loading patient worklist…</p>}><PatientWorklist api={`${API}/api`} patientId={patientId} revision={newAttemptRevision} onSelect={selectPatient} /></Suspense></SectionLoadBoundary>}
      </details>
      <details id="patient-context" className="panel context-panel"><summary>Full synthetic patient record</summary>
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

      <MealScore data={data} readiness={readiness} connected={!connectionError} busy={refreshing}
        notice={notice} error={actionError} onScore={() => void scoreCurrentMeal()} />
      <ForecastFollowUp key={patientId} api={API+"/api"} patientId={patientId} selectedId={activeForecastId} active={site.destination === "workspace" && site.anchor === "forecast-followup"}/>
      <div id="workflow-section"><ResearchWorkflow key={data.patient.patientId} api={`${API}/api`} patientId={data.patient.patientId} refreshKey={data.journal?.predictionId || ''} newAttemptRevision={newAttemptRevision} onSaved={load} connected={!connectionError} currentData={data} /></div>
      <section className="workspace-experiments" aria-label="Optional research experiments">
        <MealSimulator key={`meal-form-${patientId}-${data.currentMeal.baselineAt}`} data={data} api={`${API}/api`} ready={enoughHistory} connected={!connectionError} onRecord={draft=>{setMealDraft(draft);location.hash='meal-records';}} active={site.destination==='workspace'} />
            <MealRecords key={`meal-records-${patientId}`} api={`${API}/api`} patientId={patientId} baselineAt={data.currentMeal.baselineAt} draft={mealDraft} connected={!connectionError} onSelect={meal=>{setLinkedMeal(meal);setActiveForecastId(null);location.hash='twin-forecast';}}/>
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
function capitalize(text: string) { return text.charAt(0).toUpperCase() + text.slice(1); }

export default App;
