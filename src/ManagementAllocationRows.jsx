import React from 'react';
import {showCents} from './lib/inventory-money.mjs';

const empty=()=>({center:'',amount:'',reference:'',weight:''});
export function allocationInput(field,rows,signed){
  if(!Array.isArray(rows)||!rows.length)throw Error('Add at least one cost center.');
  const seen=new Set();
  return rows.map((row,i)=>{
    if(!row.center)throw Error('Choose a cost center for row '+(i+1)+'.');
    const key=field.type==='managementGrossRows'?JSON.stringify([row.center,row.reference.trim()]):row.center;
    if(seen.has(key))throw Error(field.type==='managementGrossRows'?'Use a distinct source for each entry in the same center.':'Use each cost center once in this allocation.');
    seen.add(key);
    if(field.type==='managementWeights'){
      const weight=Number(row.weight);
      if(!/^\d+$/.test(String(row.weight))||!Number.isSafeInteger(weight)||weight<=0)throw Error('Enter a positive whole weight for row '+(i+1)+'.');
      return {center:row.center,weight};
    }
    const amountCents=signed(row.amount);
    if(amountCents==='0')throw Error('Enter a nonzero amount for row '+(i+1)+'.');
    if(field.type==='managementGrossRows'){
      const reference=row.reference?.trim();
      if(!reference)throw Error('Enter a source reference for row '+(i+1)+'.');
      return {center:row.center,amountCents,reference};
    }
    return {center:row.center,amountCents};
  });
}
export default function ManagementAllocationRows({field,items,value,onChange,account,signed,current}){
  const rows=value??[empty()],weights=field.type==='managementWeights',gross=field.type==='managementGrossRows';
  function setCell(index,key,val){onChange(rows.map((row,i)=>i===index?{...row,[key]:val}:row));}
  const total=rows.reduce((sum,row)=>{
    if(sum===null||!row.amount)return null;
    try{return sum+BigInt(signed(row.amount));}catch{return null;}
  },0n);
  return <fieldset className="management-allocation"><legend>{field.label}</legend>
    {account&&!weights&&<p>Sealed account amount · <strong>{showCents(account.amountCents)}</strong></p>}
    {current&&!weights&&<p>Edition {current.revision} assigns <strong>{showCents(current.result.accountAllocation.allocatedCents)}</strong> and leaves <strong>{showCents(current.result.accountAllocation.unassignedCents)}</strong> unassigned. Saving these entries replaces that allocation.</p>}
    {rows.map((row,i)=><fieldset key={i}><legend>Row {i+1}</legend>
      <label>Cost center {i+1}<select aria-label={'Cost center '+(i+1)} required value={row.center} onChange={e=>setCell(i,'center',e.target.value)}>
        <option value="">Choose a cost center</option>{items.map(c=><option key={c.code} value={c.code}>{c.code} · {c.label}</option>)}</select></label>
      {weights?<label>Weight {i+1}<input required type="number" min="1" step="1" value={row.weight} onChange={e=>setCell(i,'weight',e.target.value)}/></label>:
        <label>Amount (USD) {i+1}<input required inputMode="decimal" placeholder="0.00" value={row.amount} onChange={e=>setCell(i,'amount',e.target.value)}/></label>}
      {gross&&<label>Source reference {i+1}<input required value={row.reference} onChange={e=>setCell(i,'reference',e.target.value)}/></label>}
      {rows.length>1&&<button type="button" className="text-button" onClick={()=>onChange(rows.filter((_,n)=>n!==i))}>Remove row {i+1}</button>}</fieldset>)}
    <button type="button" className="button secondary" onClick={()=>onChange([...rows,empty()])}>Add row</button>
    {!weights&&total!==null&&<p>Entered total · <strong>{showCents(total)}</strong></p>}
  </fieldset>;
}
