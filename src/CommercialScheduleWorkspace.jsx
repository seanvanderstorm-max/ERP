import React, {useEffect, useRef, useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {centsToDollars, dollarsToCents} from './lib/supplement-format.mjs';
import CommercialCertificates from './CommercialCertificates.jsx';
import CommercialProgressApplications from './CommercialProgressApplications.jsx';

const readGrants=['contracts:read','jobs:read','customers:read','properties:read','deliveries:read','proposals:read','estimates:read','inspections:read'];
const states={draft:'Draft',in_review:'Awaiting review',accepted:'Accepted',returned:'Returned for correction'};
const actions={prepare:'Draft saved',submit:'Submitted for review',accept:'Accepted',return:'Returned for correction'};
const basisNames={net_sales:'Contract price before tax',total_with_tax:'Contract price including tax'};
const isCents=v=>typeof v==='string'&&/^(0|[1-9]\d{0,17})$/.test(v);
const isHash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const money=v=>'$'+centsToDollars(v);
const invalid=()=>Error('The saved schedule could not be verified. Refresh the contract and try again.');
const blankLine=()=>({rowId:crypto.randomUUID(),key:'',description:'',amount:''});

function normalizedLines(lines){
  const keys=new Set();
  return lines.map(({key,description,amount})=>{
    key=key.trim().toUpperCase();description=description.trim();
    if(!key||!description||!amount)throw Error('Enter a code, description and amount for every line.');
    if(!/^[A-Z0-9_.:-]{1,64}$/.test(key))throw Error('Use letters, digits, periods, underscores, colons or hyphens in line codes.');
    if(keys.has(key))throw Error('Each line needs a unique code.');
    keys.add(key);
    const scheduledCents=dollarsToCents(amount);
    if(!isCents(scheduledCents)||scheduledCents==='0')throw Error('Each line needs a positive USD amount with up to two decimal places.');
    return {key,description,scheduledCents};
  });
}
function verifyEvent(event){
  if(!event||!isHash(event.sha256)||!Number.isSafeInteger(event.revision)||event.revision<1||
      !Object.hasOwn(states,event.state)||!Object.hasOwn(actions,event.action)||!Object.hasOwn(basisNames,event.contractAmountBasis)||
      !Array.isArray(event.lines)||event.lines.length<1||event.lines.length>100||!isCents(event.scheduledTotalCents)||
      !event.lines.every(l=>isCents(l.scheduledCents)&&typeof l.key==='string'&&typeof l.description==='string')||
      event.lines.reduce((sum,l)=>sum+BigInt(l.scheduledCents),0n)!==BigInt(event.scheduledTotalCents))throw invalid();
}
function ScheduleDetails({event,heading}){
  return <section><h4>{heading} · Revision {event.revision}</h4><p>{states[event.state]} · {event.throughDate} · {basisNames[event.contractAmountBasis]}</p>
    <table><caption>Scheduled work items</caption><thead><tr><th scope="col">Code</th><th scope="col">Description</th><th scope="col">Amount</th></tr></thead>
      <tbody>{event.lines.map(line=><tr key={line.key}><th scope="row">{line.key}</th><td>{line.description}</td><td>{money(line.scheduledCents)}</td></tr>)}</tbody>
      <tfoot><tr><th colSpan={2} scope="row">Scheduled total</th><td>{money(event.scheduledTotalCents)}</td></tr></tfoot></table><p>{event.notes}</p></section>;
}

function SchedulePanel({record,ctx,api,onFailure}){
  const [report,setReport]=useState(null),[history,setHistory]=useState(null);
  const [lines,setLines]=useState(()=>[blankLine()]),[date,setDate]=useState(''),[basis,setBasis]=useState('');
  const [notes,setNotes]=useState(''),[decisionNotes,setDecisionNotes]=useState(''),[decision,setDecision]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[conflict,setConflict]=useState(false),[uncertain,setUncertain]=useState(false);
  const active=useRef(null),pending=useRef(null);
  useEffect(()=>()=>{active.current?.abort();active.current=null;pending.current=null;},[api]);
  const path='/v1/contracts/'+encodeURIComponent(record.id)+'/commercial-schedule';
  async function session(signal){
    const current=await api.request('/auth/session',{signal});
    if(!sameReviewScope(ctx,current?.context)||!current.csrfToken)throw Object.assign(Error('Your workspace access changed. Reopen the contract.'),{status:403});
    return current.csrfToken;
  }
  async function load(signal,token){
    const r=await api.request(path,{signal}),b=r?.basis;
    if(!b||b.contractId!==record.id||b.branchId!==record.branchId||b.jobId!==record.jobId||b.currency!=='USD'||
       !isCents(b.netSalesCents)||!isCents(b.totalCents)||!isHash(b.contractSnapshotSha256)||!isHash(r.basisSha256)||
       !Number.isSafeInteger(r.revision)||r.revision<0||(r.revision===0?r.latest!==null:r.latest?.revision!==r.revision)||
       r.financialEffect!=='none'||!['canPrepare','canSubmit','canReview'].every(k=>typeof r[k]==='boolean'))throw invalid();
    if(r.latest)verifyEvent(r.latest);
    if(r.effective){verifyEvent(r.effective);if(r.effective.state!=='accepted'||r.effective.revision>r.revision)throw invalid();}
    if(await session(signal)!==token)throw Object.assign(Error('Your session changed. Reopen the contract.'),{status:403});
    signal.throwIfAborted();setReport(r);setHistory(null);setConflict(false);
    const last=r.latest;setLines(last?last.lines.map(l=>({...l,rowId:crypto.randomUUID(),amount:centsToDollars(l.scheduledCents)})):[blankLine()]);
    setDate(last?.throughDate??'');setBasis(last?.contractAmountBasis??'');setNotes('');setDecision('');setDecisionNotes('');
  }
  async function run(work){
    if(active.current)return;
    const c=new AbortController();active.current=c;setBusy(true);setError('');setMessage('');
    try{const token=await session(c.signal);c.signal.throwIfAborted();await work(c.signal,token);}
    catch(e){
      if(c.signal.aborted)return;
      if([401,403,404].includes(e.status)){setReport(null);setHistory(null);setUncertain(false);pending.current=null;onFailure?.(e);}
      if(e.status===409||e.status===422||e.code==='SCHEDULE_INTEGRITY'||e.code==='BILLING_INTEGRITY'){setReport(null);setHistory(null);setConflict(true);pending.current=null;setUncertain(false);}
      setError(e.status===409?'The schedule or its source changed. Refresh the schedule before continuing.':e.message||'Unable to load the schedule.');
    }finally{if(active.current===c){active.current=null;setBusy(false);}}
  }
  function refresh(){void run(async(s,t)=>{await load(s,t);pending.current=null;setUncertain(false);});}
  function save(action){
    void run(async(signal,token)=>{
      if(!pending.current){
        const payload={action,expectedRevision:report.revision,basisSha256:report.basisSha256,expectedSha256:report.latest?.sha256??null,notes:(action==='prepare'?notes:decisionNotes).trim()};
        if(action==='prepare')Object.assign(payload,{throughDate:date,contractAmountBasis:basis,lines:normalizedLines(lines)});
        pending.current={key:crypto.randomUUID(),body:JSON.stringify(payload),action};
      }
      try{
        const cmd=pending.current,out=await api.request(path,{method:'POST',body:cmd.body,headers:{'content-type':'application/json','x-csrf-token':token,'idempotency-key':cmd.key},signal});
        verifyEvent(out?.event);if(out.event.action!==cmd.action||out.event.revision!==report.revision+1)throw invalid();
        await load(signal,token);pending.current=null;setUncertain(false);setMessage(actions[action]+'.');
      }catch(e){
        if(!signal.aborted){const unknown=!e.status||e.status>=500;setUncertain(unknown);if(!unknown)pending.current=null;}
        throw e;
      }
    });
  }
  function moreHistory(){
    void run(async(signal,token)=>{
      const before=history?.nextBeforeRevision;
      const out=await api.request(path+'/history?limit=25'+(before?'&beforeRevision='+before:''),{signal});
      if(!Array.isArray(out?.items)||out.items.length>25)throw invalid();
      let expected=before??(report.revision+1);
      for(const e of out.items){verifyEvent(e);if(e.revision!==--expected)throw invalid();}
      if(out.nextBeforeRevision!==null&&(!out.items.length||expected!==out.nextBeforeRevision))throw invalid();
      if(await session(signal)!==token)throw Object.assign(Error('Your session changed.'),{status:403});
      signal.throwIfAborted();setHistory({items:[...(history?.items??[]),...out.items],nextBeforeRevision:out.nextBeforeRevision});
    });
  }
  const target=basis&&report?(basis==='net_sales'?report.basis.netSalesCents:report.basis.totalCents):null;
  let problem='',scheduled=null;
  try{scheduled=normalizedLines(lines).reduce((sum,line)=>sum+BigInt(line.scheduledCents),0n);}catch(e){problem=e.message;}
  const difference=target!==null&&scheduled!==null?BigInt(target)-scheduled:null;
  const canPrepare=report?.canPrepare&&ctx.grants.includes('commercial-schedules:write');
  const canSubmit=report?.canSubmit&&ctx.grants.includes('commercial-schedules:submit');
  const canReview=report?.canReview&&report.latest?.preparedBy!==ctx.subject&&ctx.grants.includes('commercial-schedules:review');
  const last=report?.latest;
  const unsaved=canPrepare&&last&&(notes.trim()||date!==last.throughDate||basis!==last.contractAmountBasis||
    lines.length!==last.lines.length||lines.some((line,i)=>line.key!==last.lines[i].key||line.description!==last.lines[i].description||line.amount!==centsToDollars(last.lines[i].scheduledCents)));
  const locked=busy||conflict||uncertain;
  function edit(rowId,field,value){setLines(rows=>rows.map(l=>l.rowId===rowId?{...l,[field]:value}:l));}
  return <section className="card padded protected-form" aria-label="Commercial schedule of values"><h2>Commercial schedule of values</h2>
    <button type="button" className="button secondary" disabled={busy||uncertain} onClick={refresh}>{report||conflict?'Refresh schedule':'Open schedule of values'}</button>
    {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
    {uncertain&&<p role="alert">The save may have completed. <button type="button" disabled={busy} onClick={()=>save(pending.current.action)}>Retry the same save</button></p>}
    {report&&<>
      {report.effective?<ScheduleDetails heading="Accepted schedule" event={report.effective}/>:<p>No schedule has been accepted for this contract.</p>}
      {report.latest&&report.latest.revision!==report.effective?.revision&&<ScheduleDetails heading="Latest schedule" event={report.latest}/>}
      {report.effective&&<CommercialCertificates {...{record,ctx,api,onFailure}}/>}
      {report.effective&&<CommercialProgressApplications key={report.effective.sha256} schedule={report.effective} {...{record,ctx,api,onFailure}}/>}
      <p>Internal review of the retained contract. Billing and progress certification use separate workflows.</p>
      {canPrepare&&<form onSubmit={e=>{e.preventDefault();save('prepare');}}><fieldset disabled={locked}><legend>{report.latest?'Prepare a schedule revision':'Prepare a schedule'}</legend>
        <label>Contract amount basis<select required value={basis} onChange={e=>setBasis(e.target.value)}><option value="">Choose the contract amount</option>{Object.entries(basisNames).map(([v,label])=><option key={v} value={v}>{label} · {money(v==='net_sales'?report.basis.netSalesCents:report.basis.totalCents)}</option>)}</select></label>
        <label>Schedule through date<input required type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
        {lines.map((line,i)=><fieldset key={line.rowId}><legend>Work item {i+1}</legend>
          <label>Line code<input required maxLength={64} value={line.key} onChange={e=>edit(line.rowId,'key',e.target.value)}/></label>
          <label>Work description<input required maxLength={200} value={line.description} onChange={e=>edit(line.rowId,'description',e.target.value)}/></label>
          <label>Scheduled amount (USD)<input required inputMode="decimal" maxLength={20} value={line.amount} onChange={e=>edit(line.rowId,'amount',e.target.value)}/></label>
          {lines.length>1&&<button type="button" className="text-button" onClick={()=>setLines(rows=>rows.filter(l=>l.rowId!==line.rowId))}>Remove item {i+1}</button>}</fieldset>)}
        <button type="button" className="button secondary" disabled={lines.length>=100} onClick={()=>setLines(rows=>[...rows,blankLine()])}>Add work item</button>
        <p aria-live="polite">{problem|| (target===null?'Choose the contract amount to compare the total.':difference===0n?'Balanced · '+money(target):money(String(difference<0n?-difference:difference))+(difference<0n?' over the contract amount':' left to allocate'))}</p>
        <label>Preparation notes<textarea required maxLength={1000} value={notes} onChange={e=>setNotes(e.target.value)}/></label>
        <button className="button primary" disabled={difference!==0n||!date||!notes.trim()}>Save schedule draft</button>
      </fieldset></form>}
      {(canSubmit||canReview)&&<form onSubmit={e=>{e.preventDefault();save(canReview?decision:'submit');}}><fieldset disabled={locked}>
        <legend>{canReview?'Independent review':'Submit this draft'}</legend>
        {report.acceptanceBlockedReason&&<p role="status">{report.acceptanceBlockedReason}</p>}
        {canReview&&<label>Review decision<select required value={decision} onChange={e=>setDecision(e.target.value)}><option value="">Choose a decision</option><option value="accept" disabled={!!report.acceptanceBlockedReason}>Accept schedule</option><option value="return">Return for correction</option></select></label>}
        <label>{canReview?'Review notes':'Submission notes'}<textarea required maxLength={1000} value={decisionNotes} onChange={e=>setDecisionNotes(e.target.value)}/></label>
        {canSubmit&&unsaved&&<p>Save your draft changes before submitting this version.</p>}
        <button className="button primary" disabled={!decisionNotes.trim()||(canReview&&(!decision||decision==='accept'&&!!report.acceptanceBlockedReason))||(canSubmit&&Boolean(unsaved))}>{canReview?'Save review decision':'Submit for review'}</button></fieldset></form>}
      {report.latest?.state==='in_review'&&!canReview&&<p>An independent reviewer with commercial schedule review access can accept or return this schedule.</p>}
      {report.revision>0&&(!history||history.nextBeforeRevision!==null)&&<button type="button" className="button secondary" disabled={locked} onClick={moreHistory}>{history?'Load earlier revisions':'View schedule history'}</button>}
      {history&&<ol aria-label="Schedule history">{history.items.map(e=><li key={e.id}><details><summary>Revision {e.revision} · {actions[e.action]}</summary><ScheduleDetails heading="Saved schedule" event={e}/></details></li>)}</ol>}
    </>}
  </section>;
}
export default function CommercialScheduleWorkspace({record,api,ctx,onFailure}){
  if(!record||record.state!=='converted'||!record.jobId||!ctx.branchIds.includes(record.branchId)||!readGrants.every(g=>ctx.grants.includes(g)))return null;
  if(!ctx.grants.includes('commercial-schedules:read'))return <section className="card padded"><h2>Commercial schedule of values</h2><p>Your account needs commercial schedule read access to open this workflow.</p></section>;
  const scope=JSON.stringify([ctx.tenantId,ctx.entityId,ctx.subject,ctx.branchIds,ctx.grants,record.id,record.jobId,record.revision]);
  return <SchedulePanel key={scope} {...{record,api,ctx,onFailure}}/>;
}
