import {useEffect,useState} from 'react';
type Forecast={forecastId:string;createdAt:string;meal?:{mealId:string;description:string;kind:string};input:{origin:string;scenario:{carbsGrams:number;walkMinutes:number}};result:{status:string}};
type Comparison={forecastId:string;patientId:string;origin:string;asOf:string;prospective:boolean;comparisonEligible:boolean;note:string;evaluatedPairs:number;mae:number|null;persistenceMae:number|null;horizons:{minutes:number;observedAt:string;status:string;actual:number|null;projected:number|null;absoluteError:number|null}[]};
const number=(v:number|null|undefined)=>v==null?'—':v.toFixed(1);
export default function ForecastFollowUp({api,patientId,selectedId,active}:{api:string;patientId:string;selectedId:string|null;active:boolean}){
 const [rows,setRows]=useState<Forecast[]>([]),[id,setId]=useState(selectedId||''),[value,setValue]=useState<Comparison|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[revision,setRevision]=useState(0);
 const endpoint=`${api}/patients/${encodeURIComponent(patientId)}/twin/forecasts`;
 useEffect(()=>{if(selectedId)setId(selectedId);},[selectedId]);
 useEffect(()=>{
  if(!active)return;
  const stop=new AbortController();let timer:ReturnType<typeof setTimeout>;
  async function load(){
   setLoading(true);
   try{
    const signal=AbortSignal.any([stop.signal,AbortSignal.timeout(10000)]);
    const response=await fetch(endpoint,{signal});if(!response.ok)throw Error('Saved forecast list unavailable.');
    const list:Forecast[]=await response.json();const next=id||list[0]?.forecastId;
    let chosen=list.find(r=>r.forecastId===next);
    if(next&&!chosen){const single=await fetch(`${endpoint}/${encodeURIComponent(next)}`,{signal});if(!single.ok)throw Error('Selected forecast unavailable.');chosen=await single.json();if(chosen)list.unshift(chosen);}
    let comparison:Comparison|null=null;
    if(next){const detail=await fetch(`${endpoint}/${encodeURIComponent(next)}/comparison`,{signal});if(!detail.ok)throw Error('Forecast follow-up unavailable.');comparison=await detail.json();if(comparison?.patientId!==patientId||comparison.forecastId!==next)throw Error('Comparison identity mismatch.');}
    if(!stop.signal.aborted){setRows(list);setValue(comparison);setError('');if(next&&!id)setId(next);}
   }catch(e){if(!stop.signal.aborted){setValue(null);setError(e instanceof Error?e.message:'Follow-up unavailable.');}}
   finally{if(!stop.signal.aborted){setLoading(false);timer=setTimeout(()=>void load(),5000);}}
  }
  void load();return()=>{stop.abort();clearTimeout(timer);};
 },[endpoint,patientId,id,active,revision]);
 const row=rows.find(r=>r.forecastId===id);
 function download(){if(!value||!row)return;const url=URL.createObjectURL(new Blob([JSON.stringify({forecast:row,comparison:value},null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=`glucotwin-comparison-${id}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 return <section id="forecast-followup" className="panel forecast-followup" aria-labelledby="forecast-followup-title"><header className="workspace-block-heading"><p className="section-label">Saved forecast → later readings</p><h2 id="forecast-followup-title">Forecast versus observed glucose</h2><p>Exact samples at 30, 60 and 120 minutes. Missing readings are not interpolated or treated as successful predictions.</p></header>
  {error&&<p role="alert">{error} <button className="button button-secondary" onClick={()=>setRevision(v=>v+1)}>Retry forecast follow-up</button></p>}
  {!rows.length&&!error?<p role="status">{loading?'Loading saved forecasts…':<>No physiological forecasts saved yet. <a href="#twin-forecast">Create a meal forecast</a> to begin.</>}</p>:<label>Forecast to compare<select value={id} onChange={e=>{setValue(null);setId(e.target.value);}}>{rows.map(r=><option key={r.forecastId} value={r.forecastId}>{r.meal?.description||'Unlinked comparison'} · {r.input.origin} · {r.input.scenario.carbsGrams} g / {r.input.scenario.walkMinutes} min walk</option>)}</select></label>}
  {value&&<div data-testid="forecast-comparison"><p>{row?.meal?`${row.meal.kind==='recorded'?'Recorded':'Planned'} meal: ${row.meal.description}`:'No meal record linked'} · {value.prospective?'Issued before follow-up arrived':'Retrospective / timing unverified'}</p><p>{value.note}</p>
   <div className="twin-table-scroll"><table><caption>Glucose and absolute error · mg/dL</caption><thead><tr><th>Horizon</th><th>Saved projection</th><th>Observed</th><th>Sample status</th><th>Absolute error</th></tr></thead><tbody>{value.horizons.map(p=><tr key={p.minutes}><th>+{p.minutes} min</th><td>{number(p.projected)}</td><td>{number(p.actual)}</td><td>{p.status}</td><td>{number(p.absoluteError)}</td></tr>)}</tbody></table></div>
   <p>{value.evaluatedPairs} evaluated pairs · Mean absolute error: {number(value.mae)} mg/dL · Last-reading baseline error: {number(value.persistenceMae)} mg/dL.</p><p>Errors are withheld for planned/unlinked meals, hypothetical walking, retrospective forecasts and conflicting or missing samples. Later recorded meals exclude the horizons they affect. This comparison does not establish a causal meal effect.</p>
   <button className="button button-secondary" onClick={download}>Download forecast comparison</button><small>Forecast ID: {value.forecastId} · Comparison refreshed {value.asOf}</small>
  </div>}
 </section>;
}
