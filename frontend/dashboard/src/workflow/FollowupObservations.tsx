import type { JournalRecord } from '../types';

type Props = { record: JournalRecord; status: string };

export default function FollowupObservations({ record, status }: Props) {
  const { outcome } = record;
  const baseline = Date.parse(record.baselineAt);
  const readings = new Map(outcome.readings.map(row => [Date.parse(row.observedAt), row.glucoseMgDl]));
  const minutes = Array.from({ length: outcome.expectedSamples }, (_, i) => (i + 1) * 15);
  const rise = outcome.observedRiseMgDl;
  return <section className="outcome-summary followup-observations" aria-label="Glucose observations">
    <div className="observed-heading"><h3>{status}</h3>
      <p>{outcome.receivedSamples} of {outcome.expectedSamples} expected sample times</p>
    </div>
    <dl className="followup-measurements">
      <div><dt>Highest observed</dt><dd>{outcome.observedMaxMgDl === null ? '—' : outcome.observedMaxMgDl.toFixed(0)} <small>mg/dL</small></dd></div>
      <div><dt>Peak minus baseline</dt><dd>{rise === null ? '—' : `${rise > 0 ? '+' : ''}${rise.toFixed(0)}`} <small>mg/dL</small></dd></div>
    </dl>
    <h4>Glucose after the meal <small>mg/dL</small></h4>
    <dl className="sample-schedule" aria-label="Scheduled glucose readings">
      {minutes.map(minute => {
        const value = readings.get(baseline + minute * 60_000);
        return <div key={minute}><dt>+{minute} min</dt><dd data-available={value !== undefined}>
          {value === undefined ? <><span aria-hidden="true">—</span><span className="sr-only">No usable reading</span></> : value.toFixed(0)}
        </dd></div>;
      })}
    </dl>
    <p className="sample-note-clinical">Synthetic readings at 15-minute intervals.{outcome.receivedSamples < outcome.expectedSamples && ' A dash marks a time without a usable reading.'}</p>
    {outcome.conflictingTimestamps > 0 && <p className="workflow-caution">Conflicting timestamps: {outcome.conflictingTimestamps}. Those values are excluded.</p>}
  </section>;
}
