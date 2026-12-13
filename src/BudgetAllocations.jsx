import React,{useId,useRef} from 'react';
import {basisPoints} from './BudgetWeights.jsx';
import {dollarsToCents} from './lib/inventory-money.mjs';

export function allocationValues(field,rows){
  if(field.type==='actualAllocations'&&Array.isArray(rows)&&!rows.length)return [];
  if(!Array.isArray(rows)||!rows.length)throw Error('Add at least one destination.');
  return rows.map((r,i)=>{
    if(!r.branch&&!r.department)throw Error('Choose a branch or department for allocation '+(i+1)+'.');
    const destination={...(r.branch?{branch:r.branch}:{}),...(r.department?{department:r.department}:{})};
    if(field.type==='allocationWeights')return {...destination,weightBps:basisPoints(r.value)};
    const text=String(r.value??'').trim();
    const amountCents=text.startsWith('-')?String(-BigInt(dollarsToCents(text.slice(1)))):dollarsToCents(text);
    return {...destination,amountCents};
  });
}

export default function BudgetAllocations({field,book,rows=[],canWithdraw=false,change}){
  const prefix=useId(),counter=useRef(0);
  const percent=field.type==='allocationWeights';
  const options=(items,key)=>items.map(item=><option value={item[key]} key={item[key]}>{item.label??item.name??item[key]}</option>);
  function update(i,name,value){change(rows.map((r,j)=>i===j?{...r,[name]:value}:r));}
  return <fieldset aria-label={field.label}><legend>{field.label}</legend>{rows.map((r,i)=>
    <div key={r.id} className="group-fields"><label>Branch<select aria-label={'Allocation '+(i+1)+' branch'} value={r.branch} onChange={e=>update(i,'branch',e.target.value)}>
      <option value="">Company-wide</option>{options(book.branches,'id')}</select></label>
      <label>Department<select aria-label={'Allocation '+(i+1)+' department'} value={r.department} onChange={e=>update(i,'department',e.target.value)}>
        <option value="">All departments</option>{options(book.departments,'code')}</select></label>
      <label>{percent?'Share (%)':'Actual amount (USD)'}<input required type="text" inputMode="decimal" value={r.value}
        aria-label={'Allocation '+(i+1)+(percent?' percent':' amount')} onChange={e=>update(i,'value',e.target.value)}/></label>
      <button className="text-button" type="button" onClick={()=>change(rows.filter((_,j)=>i!==j))}>Remove allocation {i+1}</button></div>)}
    {canWithdraw&&<button className="text-button" type="button" onClick={()=>change([])}>Return full amount to unassigned</button>}
    <button className="button secondary" type="button" onClick={()=>change([...rows,{id:prefix+'-'+(++counter.current),branch:'',department:'',value:''}])}>Add allocation</button>
  </fieldset>;
}
