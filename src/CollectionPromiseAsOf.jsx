import React,{useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {applyThrough,dateQuery,promiseDateBases,promiseDay,promiseStatusNames,verifiedPromiseAsOf,verifiedPromiseDatePage} from './lib/collection-promise-as-of.mjs';

function Basis({label,value,onChange}){return <label>{label}<select aria-label={label} value={value} onChange={e=>onChange(e.target.value)}>
  {Object.entries(promiseDateBases).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>;}
function AsOfResult({entry}){
  const r=entry.report;
  return <section aria-label="As-of promise result"><h6>{promiseStatusNames[r.status]}</h6>
    <p>{r.asOfDate} · {promiseDateBases[r.basis]} · {r.timeZone}</p>
    {r.terms?<><p>{r.payer.payerName} · Invoice {r.invoice.invoiceReference} · {r.terms.sourceReference}</p>
      <p>{r.terms.promisedBy} · Promise date {r.terms.promiseDate} · Expected {r.terms.expectedDate}</p>
      <p>Promised {signedDollars(r.promisedCents)} · Matched {signedDollars(r.matchedCents)} · Remaining {signedDollars(r.remainingCents)}</p></>:
      <p>No operative promise amount on this date and evidence basis.</p>}
    {r.status==='overdue'&&<p>Days overdue {r.overdueDays}</p>}
    {r.excessMatchedCents!=='0'&&<p>Matched above the terms effective on this date {signedDollars(r.excessMatchedCents)}</p>}
    {!!r.matches.length&&<ul aria-label="Applications included in status">{r.matches.map(m=><li key={m.match.id}>{signedDollars(m.amountCents)} · Applied {m.applicationDate} · Effective {m.effectiveDate} ·
      {' '}{m.sourceStatus==='externally_recorded'?'Verified external application':'Accepted RoofUs preparation'} · Match revision {m.match.revision}</li>)}</ul>}
    <details><summary>Reproduce this result</summary><p>History through revision {entry.through.revision} · <code>{entry.through.sha256}</code></p>
      <p>Latest recorded revision {entry.latest.revision}</p><p>Report SHA-256 <code>{r.sha256}</code></p></details></section>;
}
export function PromiseAsOf({api,ctx,job,path,detail,initial,onFailure}){
  const id=detail.promise.promiseId,url=path+'/'+id+'/as-of',action=useAmendmentAction({api,ctx,path:url,onFailure});
  const [date,setDate]=useState(initial?.report.asOfDate??promiseDay()),[basis,setBasis]=useState(initial?.report.basis??'source_dates'),[result,setResult]=useState(initial??null);
  const [revision,setRevision]=useState(''),[hash,setHash]=useState('');
  async function compare(signal,mode){
    const locked=mode==='same'?result?.through:mode==='entered'?{revision,sha256:hash.trim()}:null;
    const day=mode==='same'?result.report.asOfDate:date,b=mode==='same'?result.report.basis:basis;
    const q=dateQuery(day,b);if(locked)applyThrough(q,String(locked.revision),locked.sha256);
    const data=await api.request(url+'?'+q,{signal});
    if(!await verifiedPromiseAsOf(data,job,{id,date:day,basis:b,pin:locked})||mode==='same'&&data.report.sha256!==result.report.sha256)
      throw Error('The dated promise and its source history could not be verified.');
    if(!signal.aborted){setDate(day);setBasis(b);setResult(data);}
  }
  return <section aria-label="Promise status by date"><h6>Promise status by date</h6>
    {detail.today&&<p>As of {detail.today.asOfDate} · {promiseStatusNames[detail.today.status]}</p>}
    <form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(s=>compare(s,'latest'));}}><fieldset disabled={action.locked}><legend>Review a date in Chicago</legend>
      <label>As-of date<input required type="date" max={promiseDay()} value={date} onChange={e=>setDate(e.target.value)}/></label>
      <Basis label="Promise date basis" value={basis} onChange={setBasis}/>
      <p>Source dates use the dates on the underlying evidence. Recorded by end of day includes evidence staff had entered by that date.</p>
    </fieldset><button className="button secondary" disabled={action.locked}>Check promise status</button></form>
    <details><summary>Use a saved history cutoff</summary><label>Saved history revision<input inputMode="numeric" value={revision} onChange={e=>setRevision(e.target.value)}/></label>
      <label>Saved history SHA-256<input maxLength={64} value={hash} onChange={e=>setHash(e.target.value)}/></label>
      <button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>compare(s,'entered'))}>Check saved history cutoff</button></details>
    {action.error&&<p role="alert">{action.error}</p>}
    {result&&<><AsOfResult entry={result}/><button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>compare(s,'same'))}>Recheck same history</button></>}
  </section>;
}
export function JobPromisesByDate({api,ctx,job,path,onFailure,onOpen}){
  const url=path+'/as-of',action=useAmendmentAction({api,ctx,path:url,onFailure}),[date,setDate]=useState(promiseDay),[basis,setBasis]=useState('source_dates'),[status,setStatus]=useState('overdue');
  const [view,setView]=useState(null),[trail,setTrail]=useState([null]);
  async function find(signal,query,pages){
    const after=pages.at(-1),q=dateQuery(query.date,query.basis);q.set('status',query.status);q.set('limit','25');if(after)q.set('afterId',after);
    const data=await api.request(url+'?'+q,{signal});
    if(!await verifiedPromiseDatePage(data,job,query,after))throw Error('The dated job promise list could not be verified.');
    if(!signal.aborted){setView({query,data});setTrail(pages);}
  }
  return <section aria-label="Job promises by date"><h5>Job promises by date</h5>
    <form className="protected-form" onSubmit={e=>{e.preventDefault();action.run(s=>find(s,{date,basis,status},[null]));}}><fieldset disabled={action.locked}><legend>Find promises by due status</legend>
      <label>Job promise as-of date<input type="date" max={promiseDay()} value={date} required onChange={e=>setDate(e.target.value)}/></label><Basis label="Job promise date basis" value={basis} onChange={setBasis}/>
      <label>Promise status filter<select aria-label="Promise status filter" value={status} onChange={e=>setStatus(e.target.value)}><option value="all">All statuses</option>
        {Object.entries(promiseStatusNames).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
    </fieldset><button className="button secondary" disabled={action.locked}>Find promises by date</button></form>
    {action.error&&<p role="alert">{action.error}</p>}
    {view&&<><p>{view.query.date} · {promiseDateBases[view.query.basis]} · {promiseStatusNames[view.query.status]??'All statuses'}</p>
      {!view.data.items.length&&<p>No matching promises on this page.</p>}
      <ul>{view.data.items.map(v=>{const r=v.report,label=r.payer?.payerName??r.promiseId;return <li key={r.promiseId}>{r.invoice?.invoiceReference??'Historical record'} · {label} · {promiseStatusNames[r.status]}{r.terms&&<> · Remaining {signedDollars(r.remainingCents)}</>}{' '}
        <button type="button" className="text-button" disabled={action.locked} onClick={()=>action.run(s=>onOpen(v,s))}>Open dated promise {label}</button></li>;})}</ul>
      {(trail.length>1||view.data.nextAfterId)&&<nav aria-label="Dated promise pages"><button type="button" className="text-button" disabled={action.locked||trail.length===1} onClick={()=>action.run(s=>find(s,view.query,trail.slice(0,-1)))}>Previous dated promises</button>
        <button type="button" className="text-button" disabled={action.locked||!view.data.nextAfterId} onClick={()=>action.run(s=>find(s,view.query,[...trail,view.data.nextAfterId]))}>Next dated promises</button></nav>}</>}
  </section>;
}
