import { useState } from 'react';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import synthetic from './benchmark-synthetic.json';
import shanghai from './benchmark-shanghai.json';
import eligibility from './benchmark-meal-eligibility.json';
import duke from './benchmark-big-ideas.json';
import cgmacros from './benchmark-cgmacros.json';

type Horizon = {
  minutes: number;
  matched: number;
  missing: number;
  conflicting: number;
  twinMae: number | null;
  persistenceMae: number | null;
};

const decimal = (value: number | null) => value === null ? '—' : value.toFixed(1);
const count = (value: number) => value.toLocaleString('en-US');

function ReportDownload({ report, filename, children }: { report: object; filename: string; children: string }) {
  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <button type="button" className="button button-secondary" onClick={download}>{children}</button>;
}

function BenchmarkTable({ horizons, label }: { horizons: Horizon[]; label: string }) {
  return <div className="evidence-table-wrap">
    <table>
      <caption>{label} · Mean absolute error in mg/dL. Lower is better.</caption>
      <thead><tr>
        <th scope="col">Horizon</th><th scope="col">Twin error</th><th scope="col">Last-reading error</th>
        <th scope="col">Matched</th><th scope="col">Missing</th><th scope="col">Conflicting</th>
      </tr></thead>
      <tbody>{horizons.map(row => <tr key={row.minutes}>
        <th scope="row">{row.minutes} min</th><td>{decimal(row.twinMae)}</td><td>{decimal(row.persistenceMae)}</td>
        <td>{count(row.matched)}</td><td>{count(row.missing)}</td><td>{count(row.conflicting)}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

type ComparedErrors = {
  matched: number;
  persistenceMae: number | null;
  cgmOnlyMae: number | null;
  mealAwareMae: number | null;
};

function CGMacrosTable({ rows, caption }: {
  rows: (ComparedErrors & { minutes: number })[];
  caption: string;
}) {
  return <div className="evidence-table-wrap">
    <table>
      <caption>{caption} · Mean absolute error in mg/dL. Lower is better.</caption>
      <thead><tr><th scope="col">Horizon</th><th scope="col">Matched</th><th scope="col">Last reading</th>
        <th scope="col">Twin · CGM only</th><th scope="col">Twin · CGM + carbs</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.minutes}>
        <th scope="row">{row.minutes} min</th><td>{count(row.matched)}</td>
        <td>{decimal(row.persistenceMae)}</td><td>{decimal(row.cgmOnlyMae)}</td><td>{decimal(row.mealAwareMae)}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

type Example = typeof synthetic.cases[number];

function BenchmarkCase({ example }: { example: Example }) {
  const [open, setOpen] = useState(false);
  const origin = Date.parse(example.input.origin);
  const history = example.input.readings.map(reading => ({
    minutes: (Date.parse(reading.observedAt) - origin) / 60000,
    glucose: reading.glucoseMgDl,
  }));
  const measured = example.result.measured;
  const points = [
    ...history.map(point => ({
      minutes: point.minutes,
      history: point.glucose,
      twin: point.minutes === 0 ? measured : null,
      lastReading: point.minutes === 0 ? measured : null,
      observed: null,
    })),
    ...example.result.curve.map(point => ({
      minutes: point.minutes,
      history: null,
      twin: point.scenario,
      lastReading: measured,
      observed: example.comparison.find(pair => pair.minutes === point.minutes)?.observed ?? null,
    })),
  ];
  const better = example.kind === 'beat-baseline';
  const title = `${example.description} · twin error ${better ? 'lower' : 'higher'}`;
  return <details id={`benchmark-case-${example.kind}`} className="evidence-disclosure benchmark-case"
    onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{title}</summary>
    <p>Fictional meal at {example.input.origin.replace('T', ' ').slice(0, 16)} UTC · {example.input.scenario.carbsGrams} g carbohydrate · {measured} mg/dL at mealtime.</p>
    <p>Across the three horizons, the twin’s mean absolute error was {decimal(Math.abs(example.errorDifference))} mg/dL {better ? 'lower' : 'higher'} than the last-reading baseline.</p>
    {open && <figure className="benchmark-figure">
      <figcaption>Glucose in mg/dL by minutes from mealtime</figcaption>
      <div className="benchmark-chart">
        <ResponsiveContainer width="100%" height="100%"><LineChart data={points} margin={{ top: 10, right: 24, bottom: 4, left: 0 }}>
          <CartesianGrid stroke="var(--border)" vertical={false}/>
          <XAxis dataKey="minutes" type="number" ticks={[-120, -60, 0, 60, 120]} domain={[-120, 120]}
            tickFormatter={minute => minute === 0 ? 'Meal' : `${minute > 0 ? '+' : ''}${minute}`} tick={{ fontSize: 11 }}/>
          <YAxis width={40} tick={{ fontSize: 11 }} domain={['auto', 'auto']}/>
          <Tooltip labelFormatter={minute => `${minute} min from meal`} formatter={value => `${Number(value).toFixed(1)} mg/dL`}
            contentStyle={{ background: 'var(--card)', borderColor: 'var(--border)' }}/>
          <Line dataKey="history" name="Pre-meal CGM" stroke="var(--chart-recorded)" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false}/>
          <Line dataKey="twin" name="Saved forecast" stroke="var(--primary)" strokeWidth={2.5} dot={false} isAnimationActive={false}/>
          <Line dataKey="lastReading" name="Last-reading baseline" stroke="var(--muted-foreground)" strokeDasharray="5 4" dot={false} isAnimationActive={false}/>
          <Line dataKey="observed" name="Later CGM" stroke="var(--chart-recorded)" strokeWidth={0}
            dot={{ r: 5, fill: 'var(--chart-recorded)', strokeWidth: 0 }} isAnimationActive={false}/>
        </LineChart></ResponsiveContainer>
      </div>
      <ul className="benchmark-legend" aria-label="Chart legend">
        <li className="benchmark-history">Pre-meal CGM</li><li className="benchmark-forecast">Saved forecast</li>
        <li className="benchmark-persistence">Last-reading baseline</li><li className="benchmark-measured">Later CGM</li>
      </ul>
    </figure>}
    <div className="evidence-table-wrap">
      <table>
        <caption>Saved forecast and observed comparison · mg/dL</caption>
        <thead><tr><th scope="col">Horizon</th><th scope="col">Twin</th><th scope="col">Last reading</th><th scope="col">Observed</th></tr></thead>
        <tbody>{example.comparison.map(pair => <tr key={pair.minutes}>
          <th scope="row">+{pair.minutes} min</th><td>{decimal(pair.twin)}</td>
          <td>{decimal(pair.persistence)}</td><td>{decimal(pair.observed)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <details className="evidence-disclosure"><summary>Pre-meal glucose readings</summary>
      <div className="evidence-table-wrap"><table>
        <caption>Exact forecast inputs · mg/dL</caption>
        <thead><tr><th scope="col">Minutes from meal</th><th scope="col">Glucose</th></tr></thead>
        <tbody>{history.map(reading => <tr key={reading.minutes}><th scope="row">{reading.minutes}</th><td>{reading.glucose}</td></tr>)}</tbody>
      </table></div>
    </details>
    <ReportDownload report={example} filename={`glucotwin-${example.mealId}.json`}>Download saved forecast</ReportDownload>
  </details>;
}

export default function BenchmarkEvidence() {
  const lastReadingWins = shanghai.horizons.every(row =>
    row.twinMae !== null && row.persistenceMae !== null && row.persistenceMae < row.twinMae);
  return <section className="evidence-section forecast-benchmark" id="forecast-benchmark" aria-labelledby="forecast-benchmark-title">
    <h2 id="forecast-benchmark-title">Glucose forecast benchmark</h2>
    <p>The twin projects a glucose curve. The comparison baseline holds the last available reading constant. Within each cohort, every model uses the same follow-up values at 30, 60 and 120 minutes.</p>

    <h3>Independent meal cohort · BIG IDEAs Lab</h3>
    <p>Participants had high-normal or prediabetic-range HbA1c at enrollment. Food logs were matched to native Dexcom readings. The carbohydrate-aware twin had higher error than the last reading at all three horizons in this cohort.</p>
    <CGMacrosTable rows={duke.horizons} caption="BIG IDEAs Lab · logged meals"/>
    <details className="evidence-disclosure"><summary>Uncertainty across participants</summary>
    <p>95% paired bootstrap intervals for meal-aware error minus last-reading error, in mg/dL. Positive values favor the last reading. Each draw resamples whole participants and retains their meals.</p>
    <div className="evidence-table-wrap"><table><thead><tr><th>Horizon</th><th>BIG IDEAs Lab</th><th>CGMacros</th></tr></thead><tbody>{duke.horizons.map((r,i)=><tr key={r.minutes}><th>{r.minutes} min</th><td>{r.pairedDifference95.map(v=>v.toFixed(1)).join(' to ')}</td><td>{cgmacros.horizons[i].pairedDifference95.map(v=>v.toFixed(1)).join(' to ')}</td></tr>)}</tbody></table></div></details>
    <p className="evidence-small">Same-time food items are summed. Inputs use the preceding sensor sample within five minutes. Outcomes use the nearest sensor sample within 2.5 minutes. The replay assumes logged carbs were known at the meal. <a href={duke.sourceUrl}>BIG IDEAs Lab v1.1.3</a></p>
    <ReportDownload report={duke} filename="glucotwin-big-ideas.json">Download BIG IDEAs Lab results</ReportDownload>

    <h3>CGMacros · Does adding carbohydrate improve the forecast?</h3>
    <p>{count(cgmacros.mealsWithPairs)} meal times with follow-up across {cgmacros.patientsWithPairs} participants from the study-defined type 2 diabetes group. The two twin curves share the same pre-meal inputs. The meal-aware curve adds the dataset’s carbohydrate estimate.</p>
    <CGMacrosTable rows={cgmacros.horizons} caption="CGMacros · Published Dexcom series"/>
    <p className="evidence-small">The published one-minute targets include interpolation. Pre-meal inputs use conservative estimates of original sensor readings from changes in slope, confirmed using the available pre-meal series. Meal carb estimates are assumed available at mealtime. <a className="text-link" href={cgmacros.sourceUrl} target="_blank" rel="noreferrer">CGMacros v1.0.0 · CC BY-NC-SA 4.0</a></p>
    <details className="evidence-disclosure">
      <summary>Check results using only reconstructed sensor targets</summary>
      <p>In this smaller check, a follow-up value counts only when its timestamp is an estimated original sensor reading identified by a change in slope.</p>
      <CGMacrosTable rows={cgmacros.horizons.map(row => ({ minutes: row.minutes, ...row.breakpointTargets }))}
        caption="CGMacros · Reconstructed sensor targets"/>
    </details>
    <div className="benchmark-actions">
      <ReportDownload report={cgmacros} filename="glucotwin-cgmacros-benchmark.json">Download CGMacros results</ReportDownload>
    </div>

    <h3>ShanghaiT2DM · CGM only</h3>
    <p>{count(shanghai.mealsWithPairs)} meal times with a matched result across {shanghai.patientsWithPairs} patients in the ShanghaiT2DM test split. The forecasts use up to two hours of pre-meal CGM and omit meal carbohydrates. This is a retrospective, single-cohort result.</p>
    {lastReadingWins && <p><strong>Holding the last reading constant had lower average error at all three horizons.</strong></p>}
    <BenchmarkTable horizons={shanghai.horizons} label="ShanghaiT2DM test split"/>
    <p className="evidence-small">{count(eligibility.exclusions.missingCarbohydrates)} logs passed the meal-description and overlap checks. This cohort has food descriptions and portion weights. Meal-aware replay would need separate carbohydrate estimates. <a className="text-link" href={shanghai.sourceUrl} target="_blank" rel="noreferrer">ShanghaiT2DM v5 · CC BY 4.0</a></p>
    <div className="benchmark-actions">
      <ReportDownload report={shanghai} filename="glucotwin-shanghai-cgm-benchmark.json">Download research results</ReportDownload>
      <ReportDownload report={eligibility} filename="glucotwin-shanghai-meal-eligibility.json">Download meal eligibility</ReportDownload>
    </div>

    <h3>Synthetic data · Meal-aware replay</h3>
    <p>{synthetic.forecasts} fictional meals with supplied carbohydrate amounts exercise the same replay and matching rules. These examples demonstrate the workflow.</p>
    <BenchmarkTable horizons={synthetic.horizons} label="Synthetic fixtures"/>
    <nav className="benchmark-actions" aria-label="Benchmark case examples">
      {synthetic.cases.map(example => <a className="text-link" key={example.kind} href={`#benchmark-case-${example.kind}`}>
        {example.kind === 'beat-baseline' ? 'Inspect a lower-error forecast' : 'Inspect a higher-error forecast'}
      </a>)}
    </nav>
    {synthetic.cases.map(example => <BenchmarkCase key={example.kind} example={example}/>)}
    <details className="evidence-disclosure"><summary>Benchmark method</summary>
      <p>All runs use the same fixed reference settings (110 mg/dL and HbA1c 7%) and the twin’s prior parameters. The replay excludes ambiguous meal timestamps and meals with another logged meal in the next two hours. A missing or conflicting follow-up value excludes that pair for every model.</p>
      <ReportDownload report={synthetic} filename="glucotwin-synthetic-meal-benchmark.json">Download synthetic results</ReportDownload>
    </details>
  </section>;
}
