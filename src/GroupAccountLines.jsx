import React,{useRef,useState} from 'react';
import {dollarsToCents,showCents} from './lib/inventory-money.mjs';

export default function GroupAccountLines({field,onChange,accounts}){
  const chartId=React.useId();
  const next=useRef(0),[rows,setRows]=useState([]);
  function parsed(r){
    return {code:r.code.trim(),label:r.label.trim(),debitCents:dollarsToCents(r.debit||'0'),creditCents:dollarsToCents(r.credit||'0')};
  }
  function edit(list){
    setRows(list);
    try{onChange(list.map(parsed));}catch{onChange(null);}
  }
  function alter(id,key,value){
    const account=key==='code'?accounts?.find(a=>a.code===value):null;
    edit(rows.map(r=>r.id===id?{...r,[key]:value,...(account&&!r.label?{label:account.label}:{})}:r));
  }
  let totals;
  try{totals=rows.map(parsed).reduce((t,r)=>[t[0]+BigInt(r.debitCents),t[1]+BigInt(r.creditCents)],[0n,0n]);}catch{totals=null;}
  return <div className="group-lines"><strong>{field.label}</strong>
    {accounts&&<datalist id={chartId}>{accounts.map(a=><option key={a.code} value={a.code}>{a.label}</option>)}</datalist>}
    {rows.map((r,i)=><fieldset key={r.id}><legend>Account line {i+1}</legend><div className="group-fields">
      {[['code','Account code'],['label','Account name'],['debit','Debit USD'],['credit','Credit USD']].map(([key,label])=>
        <label key={key}>{label}<input aria-label={label+' '+(i+1)} value={r[key]} list={key==='code'&&accounts?chartId:undefined} required={['code','label'].includes(key)}
          inputMode={['debit','credit'].includes(key)?'decimal':undefined} onChange={e=>alter(r.id,key,e.target.value)}/></label>)}</div>
      <button type="button" className="text-button" aria-label={'Remove account line '+(i+1)} onClick={()=>edit(rows.filter(item=>item.id!==r.id))}>Remove line</button></fieldset>)}
    <button type="button" className="button secondary" onClick={()=>edit([...rows,{id:next.current++,code:'',label:'',debit:'',credit:''}])}>Add account line</button>
    {totals?<p role="status">Debits {showCents(totals[0])} · Credits {showCents(totals[1])} · Difference {showCents(totals[0]-totals[1])}</p>:
      <p role="alert">Enter dollar amounts with at most two decimal places.</p>}</div>;
}
