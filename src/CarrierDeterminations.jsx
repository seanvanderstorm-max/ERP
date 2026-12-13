import React,{useEffect,useRef,useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {centsToDollars} from './lib/supplement-format.mjs';
import {submissionCalendarDate} from './lib/supplement-submission.mjs';
import {determinationNames,determinationAmount,verifyDetermination,verifyDeterminationReport} from './lib/carrier-determination.mjs';
import CarrierLineAllocations from './CarrierLineAllocations.jsx';

function Decision({event,current,children}){
  return <details><summary>{current?'Current':'Replaced'} · revision {event.revision} · {determinationNames[event.decision]} · {signedDollars(event.approvedCents)}</summary>
    <p>{event.determinationDate} ({event.timeZone}) · Evidence {event.sourceReference}</p>
    <p>{event.reason}</p>{event.replacementReason&&<p>Reason for replacement · {event.replacementReason}</p>}
    <p>Recorded by {event.actor} · {new Date(event.createdAt).toLocaleString()}</p>
    {children}
  </details>;
}
export default function CarrierDeterminations({api,ctx,submission,write,onFailure}){
  const path='/v1/supplements/'+encodeURIComponent(submission.supplementId)+'/package-submissions/'+encodeURIComponent(submission.id)+'/determinations';
  const today=submissionCalendarDate(Date.now(),submission.timeZone);
  const [report,setReport]=useState(null),[history,setHistory]=useState(null),[form,setForm]=useState(null),[busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[message,setMessage]=useState(''),[conflict,setConflict]=useState(false),[uncertain,setUncertain]=useState(false);
  const active=useRef(null),pending=useRef(null);
  useEffect(()=>()=>{active.current?.abort();active.current=null;pending.current=null;},[api]);
  async function run(work){
    if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');
    try{await work(ctrl.signal);}catch(e){if(!ctrl.signal.aborted){setError(e.message);if(e.status===401||e.status===403)onFailure?.(e);}}
    finally{if(active.current===ctrl){active.current=null;setBusy(false);}}
  }
  async function load(signal){
    const r=await verifyDeterminationReport(await api.request(path,{signal}),submission);
    if(!signal.aborted){setReport(r);setHistory(null);setConflict(false);}
  }
  function browse(){
    run(async signal=>{
      const before=history?.nextBeforeRevision;
      const page=await api.request(path+'/history'+(before?'?beforeRevision='+before:''),{signal});
      if(!Array.isArray(page?.items)||page.items.length>25||page.nextBeforeRevision!==null&&page.nextBeforeRevision!==page.items.at(-1)?.revision||
        !before&&report.latest?.sha256!==page.items[0]?.sha256)throw Error('The history changed. Refresh the current determination.');
      let previous=before?history.items.at(-1).previousSha256:report.latest.sha256;
      for(const e of page.items){await verifyDetermination(e,submission,report.requestedCents);if(e.sha256!==previous)throw Error('Determination revisions could not be verified.');previous=e.previousSha256;}
      if(!signal.aborted)setHistory({items:[...(history?.items??[]),...page.items],nextBeforeRevision:page.nextBeforeRevision});
    });
  }
  function start(){
    setForm({decision:'',amount:'',determinationDate:today,sourceReference:'',reason:'',replacementReason:'',basis:report.revision});
    setMessage('');setError('');
  }
  function set(key,value){setForm(f=>({...f,[key]:value}));}
  function select(decision){setForm(f=>({...f,decision,amount:decision==='full_approval'?centsToDollars(report.requestedCents):decision==='denial'?'0.00':''}));}
  function save(e){
    e.preventDefault();run(async signal=>{
      if(!pending.current){
        if(conflict||report.revision!==form.basis)return;
        const approvedCents=determinationAmount(form.decision,report.requestedCents,form.amount);
        const sourceReference=form.sourceReference.trim(),reason=form.reason.trim(),replacementReason=report.latest?form.replacementReason.trim():null;
        if(!sourceReference||!reason||report.latest&&!replacementReason)throw Error('Enter the evidence, determination details, and reason for replacing a prior determination.');
        const body={expectedRevision:report.revision,expectedSha256:report.latest?.sha256??null,submissionSha256:submission.sha256,
          decision:form.decision,approvedCents,determinationDate:form.determinationDate,sourceReference,reason,replacementReason};
        pending.current={key:crypto.randomUUID(),body:JSON.stringify(body),revision:report.revision+1,amount:approvedCents};
      }
      const command=pending.current;let sending=false;
      try{
        const session=await api.request('/auth/session',{signal});
        if(!sameReviewScope(ctx,session?.context)||!session.csrfToken)throw Error('Reopen the submitted package in this workspace.');
        sending=true;
        const r=await api.request(path,{method:'POST',signal,headers:{'content-type':'application/json','x-csrf-token':session.csrfToken,
          'idempotency-key':command.key},body:command.body});
        const event=await verifyDetermination(r?.event,submission,report.requestedCents);
        if(event.revision!==command.revision||event.approvedCents!==command.amount||event.actor!==ctx.subject)throw Error('Retry to confirm the saved determination.');
        if(signal.aborted)return;
        pending.current=null;setUncertain(false);setForm(null);setHistory(null);setReport({...report,revision:event.revision,latest:event,approvedCents:event.approvedCents});
        setMessage('Determination revision '+event.revision+' recorded.');
      }catch(err){
        if(signal.aborted)return;
        if(err.status===409){pending.current=null;setUncertain(false);setConflict(true);throw Error('The determination changed. Refresh and review the current total before saving.');}
        if(sending&&(!err.status||err.status>=500))setUncertain(true);else if(!uncertain)pending.current=null;throw err;
      }
    });
  }
  const changed=form&&report?.revision!==form.basis;
  return <section className="card padded" aria-label="Carrier determinations"><h5>Carrier determinations</h5>
    <button className="button secondary" disabled={busy||uncertain} onClick={()=>run(load)}>{report?'Refresh determination':'Open determination register'}</button>
    {busy&&<p role="status">Checking determination…</p>}{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
    {report&&<>
      <p>Submitted request · {signedDollars(report.requestedCents)} · Edition {submission.editionRevision}</p>
      {report.latest?<><p>Current carrier-approved total <strong>{signedDollars(report.approvedCents)}</strong></p>
        <Decision event={report.latest} current/>
        <CarrierLineAllocations key={report.latest.sha256} decision={report.latest} {...{api,ctx,path,write,onFailure}}/></>:<p>No carrier determination has been recorded for this submission.</p>}
      {write&&!form&&<button className="button secondary" disabled={busy} onClick={start}>{report.latest?'Replace carrier determination':'Record carrier determination'}</button>}
      {report.latest&&!history&&<button className="button secondary" disabled={busy} onClick={browse}>View determination history</button>}
      {history&&<section aria-label="Determination history"><h6>Determination history</h6>{history.items.map(e=><Decision key={e.sha256} event={e} current={e.revision===report.revision}>
        {e.revision!==report.revision&&<CarrierLineAllocations decision={e} write={false} {...{api,ctx,path,onFailure}}/>}
      </Decision>)}
        {history.nextBeforeRevision&&<button className="button secondary" disabled={busy||uncertain} onClick={browse}>Load earlier determinations</button>}</section>}
    </>}
    {form&&<form className="protected-form" onSubmit={save}><fieldset disabled={busy||uncertain||conflict||changed}>
      <legend>{report.latest?'Replacement determination':'Documented carrier determination'}</legend>
      <label>Carrier decision<select required value={form.decision} onChange={e=>select(e.target.value)}><option value="">Choose the recorded decision</option>
        {Object.entries(determinationNames).filter(([k])=>k!=='partial_approval'||report.requestedCents!=='0').map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label>
      <label>Total approved on this determination (USD)<input required inputMode="decimal" readOnly={form.decision!=='partial_approval'}
        value={form.amount} onChange={e=>set('amount',e.target.value)}/></label>
      <label>Determination date<input type="date" required min={submission.submittedDate} max={today}
        value={form.determinationDate} onChange={e=>set('determinationDate',e.target.value)}/></label>
      <p>Reporting time zone · {submission.timeZone}</p>
      <label>Determination evidence reference<input required maxLength={200} value={form.sourceReference} onChange={e=>set('sourceReference',e.target.value)}/></label>
      <label>Determination details<textarea required maxLength={1000} value={form.reason} onChange={e=>set('reason',e.target.value)}/></label>
      {report.latest&&<label>Reason for replacement<textarea required maxLength={500} value={form.replacementReason} onChange={e=>set('replacementReason',e.target.value)}/></label>}
    </fieldset>
      {changed&&!conflict&&<button type="button" className="button secondary" disabled={busy} onClick={()=>set('basis',report.revision)}>Use current determination as basis</button>}
      <button className="button primary" disabled={busy||!uncertain&&(conflict||changed)}>{uncertain?'Retry exact determination save':'Save carrier determination'}</button>
      {!uncertain&&<button type="button" className="text-button" disabled={busy} onClick={()=>{setForm(null);setConflict(false);setError('');}}>Cancel entry</button>}
    </form>}
  </section>;
}
