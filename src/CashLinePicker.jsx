import React,{useState} from 'react';
import {showCents} from './lib/inventory-money.mjs';

export default function CashLinePicker({plan,field,value,onChange}){
  const [query,search]=useState('');
  const eligible=(plan?.lines??[]).filter(line=>
    (!field.sourceKinds?.length||field.sourceKinds.includes(line.sourceKind))&&
    (!field.directions?.length||field.directions.includes(line.direction))&&
    (!field.categories?.length||field.categories.includes(line.category)));
  const filtered=eligible.filter(line=>[line.label,line.date,line.category,line.payer].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const current=eligible.find(line=>line.id===value?.id);
  return <div className="cash-evidence"><label>Find a planned item<input type="search" value={query}
    onChange={e=>{search(e.target.value);onChange(null);}}/></label>
    <label>{field.label}<select required={!field.optional} aria-label={field.label} value={current?.id??''} onChange={e=>{
      const line=eligible.find(row=>row.id===e.target.value);onChange(line?{id:line.id,revision:line.revision,sha256:line.sha256}:null);
    }}><option value="">Choose a planned cash item</option>{filtered.map(line=><option key={line.id} value={line.id}>{line.label} · {line.date} · {showCents(line.amountCents)}</option>)}</select></label>
    {current&&<p>{current.label} · {current.date} · {showCents(current.amountCents)}</p>}</div>;
}
