import {useEffect,useState} from 'react';
export type Ingredient = {foodId:number;grams:number};
type Food = {id:number;label:string;gramsPer100:number;url:string};

export default function FoodLookup({api, items, onChange}:{api:string;items:Ingredient[];onChange:(items:Ingredient[],estimate:string)=>void}) {
  const [foods,setFoods]=useState<Food[]>([]);
  const [selected,setSelected]=useState(''),[grams,setGrams]=useState('100'),[error,setError]=useState('');
  const [revision,refresh]=useState(0);
  useEffect(()=>{
    const stop=new AbortController();
    fetch(api+'/foods',{signal:stop.signal}).then(async r=>{
      if(!r.ok)throw Error();const list:Food[]=await r.json();if(!list.length)throw Error();
      setFoods(list);setSelected(String(list[0].id));setError('');
    }).catch(()=>{if(!stop.signal.aborted)setError('Food lookup unavailable. You can enter carbohydrate grams directly.');});
    return ()=>stop.abort();
  },[api,revision]);
  function update(next:Ingredient[]){
    const total=next.reduce((sum,item)=>sum+foods.find(f=>f.id===item.foodId)!.gramsPer100*item.grams/100,0);
    onChange(next,next.length?total.toFixed(1):'');
  }
  const weight=Number(grams);
  return <details className="food-lookup"><summary>Estimate carbohydrate from ingredients</summary>
    <p>Choose the closest preparation and weigh the edible portion. Add each ingredient, then adjust the estimated total if needed.</p>
    {error && <p role="status">{error} <button type="button" onClick={()=>refresh(v=>v+1)}>Retry lookup</button></p>}
    <label>Food or ingredient<select value={selected} onChange={e=>setSelected(e.target.value)}>{foods.map(f=><option key={f.id} value={f.id}>{f.label}</option>)}</select></label>
    <label>Ingredient weight (g)<input type="number" step="any" value={grams} onChange={e=>setGrams(e.target.value)}/></label>
    <button type="button" className="button button-secondary" disabled={!foods.length||weight<0.1||weight>2000||!Number.isFinite(weight)||items.length>=20} onClick={()=>update([...items,{foodId:Number(selected),grams:weight}])}>Add ingredient</button>
    <ul>{items.map((item,i)=>{const food=foods.find(f=>f.id===item.foodId);return food&&<li key={i}><a href={food.url} target="_blank" rel="noreferrer">{food.label}</a> · {item.grams} g portion · {(item.grams*food.gramsPer100/100).toFixed(1)} g carbohydrate <button type="button" aria-label={'Remove '+food.label} onClick={()=>update(items.filter((_,j)=>i!==j))}>Remove</button></li>;})}</ul>
    <small>USDA FoodData Central · SR Legacy · total carbohydrate per 100 g.</small>
  </details>;
}
