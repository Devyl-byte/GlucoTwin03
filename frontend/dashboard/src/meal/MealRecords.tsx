import {useEffect,useRef,useState} from 'react';

import FoodLookup,{type Ingredient} from './FoodLookup';

export type MealRecord={mealId:string;patientId:string;description:string;observedAt:string;carbsGrams:number;slowFraction:number;carbEstimate?:{source:string;estimatedGrams:number;items:{portionGrams:number;food:{label:string;url:string}}[]};kind:'planned'|'recorded';sourceSimulationId?:string;eventPrediction?:{status:string;model_score:number|null}};
export type MealDraft={simulationId:string;description:string;baselineAt:string};
type Props={api:string;patientId:string;baselineAt?:string;draft:MealDraft|null;connected:boolean;onSelect:(meal:MealRecord)=>void};
const utcInput=(value:string)=>new Date(value).toISOString().slice(0,16);

export default function MealRecords({api,patientId,baselineAt,draft,connected,onSelect}:Props){
 const [rows,setRows]=useState<MealRecord[]>([]),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
 const [description,setDescription]=useState(''),[when,setWhen]=useState(baselineAt?utcInput(baselineAt):'');
 const [ingredients,setIngredients]=useState<Ingredient[]>([]);
 const [carbs,setCarbs]=useState(''),[slow,setSlow]=useState('0.5'),[kind,setKind]=useState<'planned'|'recorded'>('planned');
 const [source,setSource]=useState<string|null>(null),[day,setDay]=useState(baselineAt?.slice(0,10)||'');
 const key=useRef(crypto.randomUUID()),pending=useRef<AbortController|null>(null);
 const endpoint=`${api}/patients/${encodeURIComponent(patientId)}/twin/meals`;
 useEffect(()=>()=>pending.current?.abort(),[endpoint]);
 useEffect(()=>{
  if(!draft)return;
  setDescription(draft.description);setWhen(utcInput(draft.baselineAt));setDay(draft.baselineAt.slice(0,10));setSource(draft.simulationId);setIngredients([]);setCarbs('');setNotice('Meal description and score linked. Enter carbohydrate grams separately.');key.current=crypto.randomUUID();
 },[draft]);
 useEffect(()=>{
  const controller=new AbortController();setLoading(true);
  fetch(endpoint,{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)])}).then(async response=>{
   if(!response.ok)throw Error('Meal history could not be loaded.');
   const data=await response.json();if(!Array.isArray(data)||data.some(r=>r.patientId!==patientId))throw Error('Invalid meal history.');
   if(!controller.signal.aborted){setRows(data);setError('');}
  }).catch(e=>{if(!controller.signal.aborted)setError(e.message);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
  return()=>controller.abort();
 },[endpoint,patientId,revision]);
 function edit(){key.current=crypto.randomUUID();setNotice('');setError('');}
 async function save(event:React.FormEvent){
  event.preventDefault();if(busy||!connected)return;
  if(!when||!carbs||!slow){setError('Enter the meal time, carbohydrate grams and absorption fraction.');return;}
  const time=new Date(`${when}:00Z`);
  if(!Number.isFinite(time.getTime())||time.getTime()%300000!==0){setError('Use a five-minute UTC timestamp, for example 12:00 or 12:05.');return;}
  const controller=new AbortController();pending.current=controller;const timeout=setTimeout(()=>controller.abort(),12000);setBusy(true);setError('');setNotice('');
  try{
   const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,body:JSON.stringify({requestId:key.current,description:description.trim(),observedAt:time.toISOString(),carbsGrams:Number(carbs),slowFraction:Number(slow),kind,sourceSimulationId:source,ingredients:ingredients.length?ingredients:undefined})});
   const row=await response.json();if(!response.ok)throw Error(response.status===409?'A recorded meal or request already exists with conflicting details. Check the saved list.':row.error||row.reason||'Meal could not be saved.');
   if(controller.signal.aborted)return;
   setRows(old=>[row,...old.filter(r=>r.mealId!==row.mealId)].sort((a,b)=>b.observedAt.localeCompare(a.observedAt)));setDay(row.observedAt.slice(0,10));setNotice('Meal saved. Open its forecast when a glucose reading exists at this timestamp.');
  }catch(e){if(pending.current===controller)setError(controller.signal.aborted?'Save not confirmed. Reload the list or retry unchanged fields; the same request will not create a duplicate.':e instanceof Error?e.message:'Meal save unavailable.');}
  finally{clearTimeout(timeout);if(!controller.signal.aborted||pending.current===controller)setBusy(false);}
 }
 const visible=rows.filter(row=>!day||row.observedAt.slice(0,10)===day);
 return <section id="meal-records" className="panel meal-records" aria-labelledby="meal-records-title">
  <header className="workspace-block-heading"><p className="section-label">Meal record → forecast → observed response</p><h2 id="meal-records-title">Daily meal record</h2><p>Save a planned or recorded synthetic meal with explicit carbohydrate grams. Total food weight is not carbohydrate weight.</p></header>
  {source&&<p className="linked-meal-note">Linked to saved meal score {source}. Changing the description or time removes that link; no score is copied to a different meal.</p>}
  <form className="meal-record-form" aria-label="Daily meal record" onSubmit={e=>void save(e)}>
   <fieldset disabled={busy||!connected}>
    <label>Meal description for record<input required maxLength={500} value={description} onChange={e=>{edit();setDescription(e.target.value);setSource(null);}}/></label>
    <label>Meal time (UTC)<input required type="datetime-local" step="300" value={when} onChange={e=>{edit();setWhen(e.target.value);setSource(null);}}/></label>
    <label>Meal status<select aria-label="Meal status" value={kind} onChange={e=>{edit();setKind(e.target.value as 'planned'|'recorded');}}><option value="planned">Planned / hypothetical</option><option value="recorded">Recorded synthetic meal</option></select></label>
    <FoodLookup api={api} items={ingredients} onChange={(items,estimate)=>{edit();setIngredients(items);setCarbs(estimate);}}/>
    <label>Meal carbohydrate (g)<input required type="number" min="0" max="200" step="any" value={carbs} onChange={e=>{edit();setCarbs(e.target.value);}}/></label>
    <label>Meal slow absorption fraction<input required type="number" min="0" max="1" step="0.1" value={slow} onChange={e=>{edit();setSlow(e.target.value);}}/></label>
    <button className="button button-primary" type="submit">{busy?'Saving meal…':'Save meal record'}</button>
   </fieldset>
  </form>
  {!connected&&<p role="status">Meal saving is paused until the API reconnects.</p>}
  {error&&<p role="alert">{error}</p>}<p role="status">{notice}</p>
  <div className="meal-history-toolbar"><label>Meal history date (UTC)<input type="date" value={day} onChange={e=>setDay(e.target.value)}/></label><button className="button button-secondary" disabled={loading||busy} onClick={()=>setRevision(v=>v+1)}>Reload meal records</button></div>
  {loading?<p role="status">Loading meal records…</p>:visible.length?<ul className="meal-record-list">{visible.map(row=><li key={row.mealId}><div><strong>{row.description}</strong><p>{utcInput(row.observedAt).replace('T',' ')} UTC · {row.kind} · {row.carbsGrams} g carbohydrate</p>{row.carbEstimate&&<details><summary>{row.carbEstimate.source} · {row.carbEstimate.estimatedGrams} g estimated</summary><ul>{row.carbEstimate.items.map((item,i)=><li key={i}><a href={item.food.url}>{item.food.label}</a> · {item.portionGrams} g portion</li>)}</ul></details>}{row.sourceSimulationId&&<small>Linked meal score: {row.eventPrediction?.status==='available'?row.eventPrediction.model_score?.toFixed(3):'Unavailable'}</small>}</div><button className="button button-secondary" disabled={busy||!connected} onClick={()=>onSelect(row)}>Forecast this meal</button></li>)}</ul>:<p>No saved meals for this date. Save a meal above or choose another date.</p>}
 </section>;
}
