import { useEffect, useState } from 'react';
export type Destination = 'overview' | 'workspace' | 'evidence' | 'future';
export function locationPatient() {
  const id = new URLSearchParams(location.search).get('patient');
  return id === 'WEEK-001' || id === 'DEMO-002' ? id : 'DEMO-001';
}
function read() {
  const hash = window.location.hash.slice(1);
  const destination: Destination = ['future','validation-roadmap'].includes(hash) ? 'future' : ['evidence','forecast-benchmark','benchmark-case-beat-baseline','benchmark-case-missed-baseline'].includes(hash) ? 'evidence' : ['','workspace','patient-context','glucose-timeline','patient-week','patient-twin','twin-forecast','phase-one-flow','prediction-section','workflow-section','forecast-followup','review-section','patient-record','meal-context','meal-records','score-step'].includes(hash) ? 'workspace' : 'overview';
  return { destination, anchor: hash, patient: locationPatient() };
}
export function useSiteLocation() {
  const [value, setValue] = useState(read);
  useEffect(() => { const update = () => setValue(read()); window.addEventListener('hashchange',update); window.addEventListener('popstate',update); return () => { window.removeEventListener('hashchange',update); window.removeEventListener('popstate',update); }; },[]);
  return value;
}
