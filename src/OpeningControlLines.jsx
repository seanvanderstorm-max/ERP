import React from 'react';
import {dollarsToCents} from './lib/inventory-money.mjs';
export default function OpeningControlLines({field,definition,values,change}){
 const rows=values[field.key]??[],cash=field.type==='opening_cash_items',primary=cash?'deposit_in_transit':definition.action==='prepare_opening_receivables'?'invoice':'bill',negative=cash?'outstanding_check':'credit';
 const keys=React.useRef([]);while(keys.current.length<rows.length)keys.current.push(crypto.randomUUID());
 const update=(index,k,v)=>change(field.key,rows.map((r,i)=>i===index?{...r,[k]:v}:r));
 return <div><h4>{field.label}</h4><p>Use one row per source reference. A certified new-company zero needs no rows.</p>
 {rows.map((r,i)=><fieldset key={keys.current[i]}>{!cash&&<label>Party<input required value={r.party} onChange={e=>update(i,'party',e.target.value)}/></label>}
 <label>Source reference<input required value={r.reference} onChange={e=>update(i,'reference',e.target.value)}/></label>
 <label>Item kind<select value={r.kind} onChange={e=>update(i,'kind',e.target.value)}><option value={primary}>{primary}</option><option value={negative}>{cash?'Outstanding check':'Credit'}</option></select></label>
 <label>Item dollars<input type="number" required min="0.01" step="0.01" defaultValue="" onChange={e=>{let v;try{v=dollarsToCents(e.target.value);}catch{v=null;}update(i,'amountCents',v);}}/></label>
 <button type="button" onClick={()=>{keys.current.splice(i,1);change(field.key,rows.filter((_,j)=>j!==i));}}>Remove reference {i+1}</button></fieldset>)}
 <button type="button" onClick={()=>change(field.key,[...rows,{...(cash?{}:{party:''}),reference:'',kind:primary,amountCents:null}])}>Add outstanding reference</button></div>;
}