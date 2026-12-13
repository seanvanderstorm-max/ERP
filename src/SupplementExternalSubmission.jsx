import React,{useEffect,useRef,useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {editionDigest} from './lib/supplement-package-editions.mjs';
import {manualSubmissionFields,submissionCalendarDate,submissionChannels,verifySubmission} from './lib/supplement-submission.mjs';
import SubmissionCorrespondence from './SubmissionCorrespondence.jsx';
import CarrierDeterminations from './CarrierDeterminations.jsx';
import SubmissionStatus from './SubmissionStatus.jsx';

const blank=()=>{
  const timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  return {submittedDate:submissionCalendarDate(Date.now(),timeZone),timeZone,channel:'',recipient:'',submissionReference:'',sourceReference:''};
};
function Submission({event,api,ctx,write,onFailure}){
  const [opened,setOpened]=useState(false);
  return <details onToggle={e=>{if(e.target===e.currentTarget&&e.currentTarget.open)setOpened(true);}}><summary>{event.submittedDate} · {submissionChannels[event.channel]} · Edition {event.editionRevision} · {event.submissionReference}</summary>
    <p>Reported date · {event.submittedDate} ({event.timeZone})</p><p>Recipient · {event.recipient}</p><p>Supporting evidence · {event.sourceReference}</p>
    <p>Recorded by {event.actor} · {new Date(event.createdAt).toLocaleString()}</p>
    <p>Source {event.superseded?'has been superseded':'matches the current edition'}.</p>
    {opened&&<SubmissionStatus submission={event} {...{api,ctx,write,onFailure}}/>}
    <SubmissionCorrespondence submission={event} {...{api,ctx,write,onFailure}}/>
    <CarrierDeterminations submission={event} {...{api,ctx,write,onFailure}}/>
  </details>;
}
export default function SupplementExternalSubmission({api,ctx,edition,decision,write,stale,source,lossDate,onFailure}){
  const path='/v1/supplements/'+encodeURIComponent(edition.supplementId)+'/package-submissions';
  const [list,setList]=useState(null),[form,setForm]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [uncertain,setUncertain]=useState(false),[conflict,setConflict]=useState(false);
  const active=useRef(null),pending=useRef(null);
  useEffect(()=>()=>{active.current?.abort();active.current=null;pending.current=null;},[api]);
  const approved=decision?.decision==='approve',latest=list?.currentEdition;
  const eligible=write&&approved&&!stale&&latest?.id===edition.id&&latest.sha256===edition.sha256&&!latest.sourceChanged&&
    list.currentSourceSha256===edition.sourceSha256&&(!source||source===edition.sourceSha256)&&
    list.currentReview?.sha256===decision.sha256&&!list.items.some(e=>e.editionId===edition.id);
  const zone=form?.timeZone??Intl.DateTimeFormat().resolvedOptions().timeZone;
  const minDate=approved?[submissionCalendarDate(decision.createdAt,zone),lossDate??''].sort().at(-1):'';
  const today=submissionCalendarDate(Date.now(),zone);
  function change(key,value){setForm(f=>({...f,[key]:value}));}
  async function run(work){
    if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');
    try{await work(ctrl.signal);}catch(e){if(!ctrl.signal.aborted){setError(e.message);if(e.status===401||e.status===403)onFailure?.(e);}}
    finally{if(active.current===ctrl){active.current=null;setBusy(false);}}
  }
  async function load(signal,more=false){
    const before=more?list.nextBeforeRevision:null;
    const r=await api.request(path+(before?'?beforeRevision='+before:''),{signal});
    if(r?.supplementId!==edition.supplementId||!editionDigest(r.currentSourceSha256)||!Array.isArray(r.items)||r.items.length>25||
      !Number.isSafeInteger(r.revision)||r.revision<0||r.items.length===0&&r.revision>0&&!more||
      r.nextBeforeRevision!==null&&(!r.items.length||r.nextBeforeRevision!==r.items.at(-1).revision||r.nextBeforeRevision<=1))
      throw Error('The submission list could not be verified.');
    if(more&&(list.revision!==r.revision||list.currentSourceSha256!==r.currentSourceSha256||list.currentEdition?.sha256!==r.currentEdition?.sha256))
      throw Error('The register changed. Refresh the submissions.');
    const start=more?before-1:r.revision;
    for(let i=0;i<r.items.length;i++){
      const e=await verifySubmission(r.items[i],edition);
      if(e.revision!==start-i||typeof e.superseded!=='boolean')throw Error('The submission history could not be verified.');
    }
    if(!signal.aborted){setList({...r,items:[...(more?list.items:[]),...r.items]});setConflict(false);}
  }
  function save(ev){
    ev.preventDefault();
    run(async signal=>{
      if(!pending.current){
        if(!eligible||conflict)return;
        const fields=manualSubmissionFields(form,minDate,today);
        const body={editionId:edition.id,editionRevision:edition.revision,editionSha256:edition.sha256,
          reviewId:decision.id,reviewSha256:decision.sha256,sourceSha256:edition.sourceSha256,...fields};
        pending.current={body:JSON.stringify(body),key:crypto.randomUUID()};
      }
      const command=pending.current;let sending=false;
      try{
        const session=await api.request('/auth/session',{signal});
        if(!sameReviewScope(ctx,session?.context)||!session.csrfToken)throw Error('Reopen this supplement in the current workspace.');
        sending=true;
        const result=await api.request(path,{method:'POST',signal,headers:{'content-type':'application/json','x-csrf-token':session.csrfToken,
          'idempotency-key':command.key},body:command.body});
        const event=await verifySubmission(result?.event,edition);
        if(event.editionSha256!==edition.sha256||event.reviewSha256!==decision.sha256||event.actor!==ctx.subject)throw Error('Retry the same save to confirm this submission record.');
        if(signal.aborted)return;
        pending.current=null;setUncertain(false);setForm(null);setMessage('External submission recorded for edition '+event.editionRevision+'.');
        setList(null);
      }catch(e){
        if(signal.aborted)return;
        if(e.status===409){pending.current=null;setConflict(true);setUncertain(false);throw Error('The edition, review or submission register changed. Refresh the submissions.');}
        if(sending&&(!e.status||e.status>=500))setUncertain(true);else if(!uncertain)pending.current=null;throw e;
      }
      await load(signal);
    });
  }
  return <section aria-label="Reported external submissions"><h5>Reported external submissions</h5>
    <p>Record a package already submitted outside RoofUs.</p>
    <button className="button secondary" disabled={busy||uncertain} onClick={()=>run(s=>load(s))}>{list?'Refresh submissions':'Open submission history'}</button>
    {busy&&<p role="status">Checking submissions…</p>}{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
    {list&&<>
      {list.items.length?<div>{list.items.map(e=><Submission key={e.sha256} event={e} {...{api,ctx,write,onFailure}}/>)}</div>:<p>No outside submission has been recorded.</p>}
      {list.nextBeforeRevision&&<button className="button secondary" disabled={busy||uncertain} onClick={()=>run(s=>load(s,true))}>Load earlier submissions</button>}
      {eligible&&!form&&<button className="button secondary" disabled={busy} onClick={()=>{setForm(blank());setMessage('');}}>Record outside submission</button>}
    </>}
    {form&&<form className="protected-form" onSubmit={save}><fieldset disabled={busy||uncertain||conflict||!eligible}>
      <legend>Submission of approved edition {edition.revision}</legend>
      <label>Date submitted<input required type="date" min={minDate} max={today} value={form.submittedDate} onChange={e=>change('submittedDate',e.target.value)}/></label>
      <p>Reporting time zone · {zone}</p>
      <label>Submission channel<select required value={form.channel} onChange={e=>change('channel',e.target.value)}>
        <option value="">Choose a channel</option>{Object.entries(submissionChannels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <label>Submission recipient<input required maxLength={200} value={form.recipient} onChange={e=>change('recipient',e.target.value)}/></label>
      <label>Submission confirmation reference<input required maxLength={120} value={form.submissionReference} onChange={e=>change('submissionReference',e.target.value)}/></label>
      <label>Supporting evidence reference<input required maxLength={200} value={form.sourceReference} onChange={e=>change('sourceReference',e.target.value)}/></label>
    </fieldset>
      <button className="button primary" disabled={busy||!uncertain&&(!eligible||conflict)}>{uncertain?'Retry exact submission record':'Save external submission record'}</button>
      {!uncertain&&<button type="button" className="text-button" disabled={busy} onClick={()=>{setForm(null);setError('');}}>Cancel record</button>}
    </form>}
  </section>;
}
