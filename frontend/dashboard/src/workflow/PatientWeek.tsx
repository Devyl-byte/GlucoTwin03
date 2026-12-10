import {useState} from 'react';
import week from './patient-week.json';

import type {MealRecord} from '../meal/MealRecords';

export default function PatientWeek({api,onSelect}:{api:string;onSelect:(meal:MealRecord)=>void}){
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function openMeal(){
    setBusy(true);setError('');
    try {
      const response=await fetch(api+'/patients/WEEK-001/twin/meals',{signal:AbortSignal.timeout(10000)});
      if(!response.ok)throw Error();
      const rows:MealRecord[]=await response.json();
      const record=rows.find(r=>r.patientId===week.patient && r.kind==='recorded' && Date.parse(r.observedAt)===Date.parse(meal.time));
      if(!record)throw Error();
      onSelect(record);
    } catch {setError('The saved meal could not be loaded. Retry when the API is connected.');}
    finally{setBusy(false);}
  }
  const [index,select]=useState(0);
  const meal=week.meals[index];
  return <details className="panel" id="patient-week" open><summary>Explore a seven-day patient replay</summary>
    <h2>What changed after four days of learning?</h2>
    <p>{week.patient} is a separate fictional patient with {week.readings.toLocaleString()} five-minute readings. Days 1–4 supplied {week.trainingMeals} meals for fitting. Days 5–7 supplied {week.meals.length} later meals for testing with frozen parameters.</p>
    <label>Inspect a held-out meal<select disabled={busy} value={index} onChange={e=>select(Number(e.target.value))}>{week.meals.map((m,i)=><option key={m.time} value={i}>Day {m.day} · {m.time.slice(11,16)} UTC · {m.grams} g carbohydrate</option>)}</select></label>
    <button type="button" className="button button-secondary" disabled={busy} onClick={()=>void openMeal()}>Open this meal in the live twin</button>{error&&<p role="status">{error}</p>}
    <p>Glucose at this meal was {meal.baseline.toFixed(1)} mg/dL. Both twins saw the same readings and the same meal.</p>
    <div className="twin-table-scroll"><table><caption>Glucose at this meal · mg/dL</caption><thead><tr><th>After eating</th><th>Last reading</th><th>Default twin</th><th>Fitted twin</th><th>Observed</th></tr></thead>
    <tbody>{meal.horizons.map(p=><tr key={p.minutes}><th>+{p.minutes} min</th><td>{p.last.toFixed(1)}</td><td>{p.prior.toFixed(1)}</td><td>{p.personal.toFixed(1)}</td><td>{p.observed.toFixed(1)}</td></tr>)}</tbody></table></div>
    <div className="twin-table-scroll"><table><caption>Mean absolute error across all nine held-out meals · mg/dL</caption><thead><tr><th>Horizon</th><th>Last reading</th><th>Default twin</th><th>Fitted twin</th></tr></thead>
    <tbody>{week.mae.map(p=><tr key={p.minutes}><th>+{p.minutes} min</th><td>{p.last.toFixed(1)}</td><td>{p.prior.toFixed(1)}</td><td>{p.personal.toFixed(1)}</td></tr>)}</tbody></table></div>
    <details><summary>Which parameters changed?</summary><ul>{['Insulin sensitivity','Glucose effectiveness','Absorption rate'].map((name,i)=><li key={name}>{name} · {week.prior[i].toPrecision(3)} → {week.fitted[i].toPrecision(3)}</li>)}</ul></details>
    <p>This saved replay uses synthetic readings generated with the same physiological equations as the twin. See <a href="#evidence">Evidence</a> for errors on independently collected readings.</p>
  </details>;
}
