import React,{useEffect,useRef,useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {submissionCalendarDate} from './lib/supplement-submission.mjs';
import {submissionActions,validStatusFields,verifyStatusEvent,verifyStatusSummary} from './lib/submission-status.mjs';

function ChangeReceipt({event}){
  return <details><summary>{submissionActions[event.action].receipt} · {event.observedDate} · Revision {event.revision}</summary>
    <p>Evidence · {event.sourceReference}</p><p>{event.reason}</p>
    <p>Recorded by {event.actor} · {new Date(event.createdAt).toLocaleString()} · Reporting time zone {event.timeZone}</p>
  </details>;
}
export default function SubmissionStatus({api,ctx,submission,write,onFailure}){
  const path='/v1/supplements/'+encodeURIComponent(submission.supplementId)+'/package-submissions/'+encodeURIComponent(submission.id)+'/lifecycle';
  const [report,setReport]=useState(null),[history,setHistory]=useState(null),[form,setForm]=useState(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false),[uncertain,setUncertain]=useState(false);
  const active=useRef(null),pending=useRef(null),failure=useRef(onFailure);
  failure.current=onFailure;
  const today=submissionCalendarDate(Date.now(),submission.timeZone);
  const action=form&&submissionActions[form.action];
  const earliest=form?.action==='correct_withdrawal'?submission.submittedDate:(report?.latest?.observedDate??submission.submittedDate);
  async function run(work){
    if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');
    try{await work(ctrl.signal);}catch(e){if(!ctrl.signal.aborted){setError(e.message);if(e.status===401||e.status===403)failure.current?.(e);}}
    finally{if(active.current===ctrl){active.current=null;setBusy(false);}}
  }
  async function load(signal){
    const current=await verifyStatusSummary(await api.request(path,{signal}),submission);
    if(!signal.aborted){setReport(current);setHistory(null);setConflict(false);setForm(f=>f?{...f,confirmed:false}:null);}
  }
  useEffect(()=>{
    run(load);
    return ()=>{active.current?.abort();active.current=null;pending.current=null;};
  },[api,path,submission.sha256]);
  function edit(field,value){setForm(f=>({...f,confirmed:false,[field]:value}));}
  function start(key){setError('');setForm({action:key,basis:report.revision,observedDate:today,sourceReference:'',reason:'',confirmed:false});}
  function browse(){
    run(async signal=>{
      const before=history?.nextBeforeRevision;
      const page=await api.request(path+'/history'+(before?'?beforeRevision='+before:''),{signal});
      if(!Array.isArray(page?.items)||!page.items.length||page.items.length>25)throw Error('Refresh the status and open its history again.');
      let revision=before?before-1:report.revision,sha=before?history.items.at(-1).previousSha256:report.latest.sha256;
      for(const event of page.items){
        await verifyStatusEvent(event,submission);
        if(event.revision!==revision--||event.sha256!==sha)throw Error('The status history changed. Refresh the submission status.');
        sha=event.previousSha256;
      }
      if(page.nextBeforeRevision!==(revision?page.items.at(-1).revision:null))throw Error('The status history cursor could not be verified.');
      if(!signal.aborted)setHistory({items:[...(before?history.items:[]),...page.items],nextBeforeRevision:page.nextBeforeRevision});
    });
  }
  function save(e){
    e.preventDefault();
    run(async signal=>{
      if(!pending.current){
        if(conflict||!form.confirmed||form.basis!==report.revision||action.before!==report.status)return;
        const fields=validStatusFields(form,earliest,today);
        const body={expectedRevision:report.revision,expectedSha256:report.latest?.sha256??null,submissionSha256:submission.sha256,action:form.action,...fields};
        pending.current={body,key:crypto.randomUUID()};
      }
      const command=pending.current;let sending=false;
      try{
        const session=await api.request('/auth/session',{signal});
        if(!sameReviewScope(ctx,session?.context)||!session.csrfToken)throw Error('Reopen the submission in your current workspace.');
        sending=true;
        const result=await api.request(path,{signal,method:'POST',headers:{'content-type':'application/json','x-csrf-token':session.csrfToken,
          'idempotency-key':command.key},body:JSON.stringify(command.body)});
        const event=await verifyStatusEvent(result?.event,submission);
        const body=command.body;
        if(event.revision!==body.expectedRevision+1||event.previousSha256!==body.expectedSha256||event.actor!==ctx.subject||
          event.action!==body.action||event.observedDate!==body.observedDate||event.reason!==body.reason||event.sourceReference!==body.sourceReference)
          throw Error('Retry the same change to verify the saved receipt.');
        if(signal.aborted)return;
        pending.current=null;setUncertain(false);setForm(null);setHistory(null);setReport({...report,status:event.status,latest:event,revision:event.revision});
      }catch(err){
        if(signal.aborted)return;
        if(err.status===409){pending.current=null;setUncertain(false);setConflict(true);throw Error('The submission changed. Refresh its status before confirming a change.');}
        if(sending&&(!err.status||err.status>=500))setUncertain(true);else if(!uncertain)pending.current=null;throw err;
      }
    });
  }
  const outdated=form&&report?.revision!==form.basis;
  return <section className="card padded" aria-label="Submission status"><h5>Submission status</h5>
    {busy&&<p role="status">Checking submission status…</p>}{error&&<p role="alert">{error}</p>}
    {report&&<><p role="status">Submission is <strong>{report.status==='active'?'active':'withdrawn'}</strong></p>
      <p>For {submission.submissionReference} · Edition {submission.editionRevision}. Carrier decisions and payments are tracked separately.</p>
      {report.latest?<ChangeReceipt event={report.latest}/>:<p>Original submission · {submission.submittedDate} ({submission.timeZone})</p>}
      {write&&!form&&Object.entries(submissionActions).filter(([,a])=>a.before===report.status).map(([key,a])=>
        <button key={key} className="button secondary" disabled={busy} onClick={()=>start(key)}>{a.label}</button>)}
    </>}
    <button className="button secondary" disabled={busy||uncertain} onClick={()=>run(load)}>Refresh submission status</button>
    {report?.latest&&!history&&<button className="button secondary" disabled={busy||uncertain} onClick={browse}>View status history</button>}
    {history&&<section aria-label="Submission status history"><h6>Status history</h6>{history.items.map(event=><ChangeReceipt key={event.id} event={event}/>)}
      {history.nextBeforeRevision&&<button className="button secondary" disabled={busy||uncertain} onClick={browse}>Earlier status changes</button>}</section>}
    {form&&<form className="protected-form" onSubmit={save}><fieldset disabled={busy||uncertain||conflict||outdated}>
      <legend>{action.label} · {submission.submissionReference}</legend>
      <label>Status change date<input required type="date" min={earliest} max={today} value={form.observedDate} onChange={e=>edit('observedDate',e.target.value)}/></label>
      <p>Reporting time zone · {submission.timeZone}</p>
      <label>Status change evidence reference<input required maxLength={200} value={form.sourceReference} onChange={e=>edit('sourceReference',e.target.value)}/></label>
      <label>Reason for status change<textarea required maxLength={1000} value={form.reason} onChange={e=>edit('reason',e.target.value)}/></label>
      <label><input type="checkbox" checked={form.confirmed} onChange={e=>edit('confirmed',e.target.checked)}/>I confirm that submission {submission.submissionReference} should be marked {action.after}.</label>
    </fieldset>
    {outdated&&!conflict&&<p>The current submission status changed. Review it and start a new entry for the appropriate action.</p>}
    <button className="button primary" disabled={busy||!uncertain&&(!form.confirmed||conflict||outdated)}>{uncertain?'Retry exact status change':action.confirm}</button>
    {!uncertain&&<button type="button" className="text-button" disabled={busy} onClick={()=>{setForm(null);setError('');}}>Cancel status change</button>}
    </form>}
  </section>;
}
