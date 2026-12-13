import React,{useEffect,useRef,useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {submissionCalendarDate} from './lib/supplement-submission.mjs';
import {editionDigest} from './lib/supplement-package-editions.mjs';
import {correspondenceFields,correspondenceNames,verifyCorrespondence} from './lib/submission-correspondence.mjs';

function Entry({e}){
  return <li><strong>{correspondenceNames[e.kind]} · {e.sourceReference}</strong>
    <p>{e.observedDate} · Entry {e.revision}{e.dueDate?' · Due '+e.dueDate:''}</p>
    {e.kind==='reply'&&<p>Resolved request {e.requestRevision} · {e.requestReference}</p>}
    <p>{e.note}</p></li>;
}
export default function SubmissionCorrespondence({api,ctx,submission,write,onFailure,requestTarget,onReplyRecorded}){
  const path='/v1/supplements/'+encodeURIComponent(submission.supplementId)+'/package-submissions/'+encodeURIComponent(submission.id)+'/correspondence';
  const [data,setData]=useState(null),[form,setForm]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [conflict,setConflict]=useState(false),[uncertain,setUncertain]=useState(false);
  const active=useRef(null),pending=useRef(null);
  useEffect(()=>()=>{active.current?.abort();active.current=null;pending.current=null;},[api]);
  const today=submissionCalendarDate(Date.now(),submission.timeZone);
  function start(kind,request=null){
    setForm({kind,request,observedDate:today,dueDate:'',note:'',sourceReference:''});setError('');setMessage('');setConflict(false);
  }
  function update(key,value){setForm(v=>({...v,[key]:value}));}
  async function run(work){
    if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');
    try{await work(ctrl.signal);}catch(e){if(!ctrl.signal.aborted){setError(e.message);if(e.status===401||e.status===403)onFailure?.(e);}}
    finally{if(active.current===ctrl){active.current=null;setBusy(false);}}
  }
  async function head(signal){
    const value=await api.request(path,{signal});
    if(value?.supplementId!==submission.supplementId||value.submissionId!==submission.id||value.submissionSha256!==submission.sha256||
      value.timeZone!==submission.timeZone||value.submittedDate!==submission.submittedDate||!Number.isSafeInteger(value.revision)||value.revision<0||
      !Number.isSafeInteger(value.openCount)||value.openCount<0||value.openCount>value.revision||
      (value.revision===0?value.latestSha256!==null:!editionDigest(value.latestSha256)))throw Error('The submission correspondence could not be verified.');
    return value;
  }
  async function page(kind,before,signal){
    const r=await api.request(path+'/'+kind+(before?'?beforeRevision='+before:''),{signal});
    if(!Array.isArray(r?.items)||r.items.length>25||r.nextBeforeRevision!==null&&r.nextBeforeRevision!==r.items.at(-1)?.revision)
      throw Error('The correspondence list could not be verified.');
    let prior=before??Infinity;
    for(const e of r.items){
      await verifyCorrespondence(e,submission);
      if(e.revision>=prior||kind==='open-requests'&&e.kind!=='information_request')throw Error('The correspondence list order changed.');
      prior=e.revision;
    }
    return r;
  }
  async function refresh(signal){
    for(let attempt=0;attempt<2;attempt++){
      if(requestTarget){
        const summary=await head(signal);
        const open=await page('open-requests',requestTarget.revision<2147483647?requestTarget.revision+1:null,signal);
        const checked=await head(signal);
        if(summary.latestSha256!==checked.latestSha256)continue;
        const items=open.items.filter(r=>r.id===requestTarget.id&&r.sha256===requestTarget.sha256&&r.revision===requestTarget.revision);
        if(!signal.aborted){setData({summary:checked,open:{items,nextBeforeRevision:null}});setConflict(false);}
        return;
      }
      const [summary,history,open]=await Promise.all([head(signal),page('history',null,signal),page('open-requests',null,signal)]);
      const checked=await head(signal);
      if(summary.latestSha256!==checked.latestSha256||summary.latestSha256!==(history.items[0]?.sha256??null)||
        (open.nextBeforeRevision===null?open.items.length!==checked.openCount:open.items.length>=checked.openCount))continue;
      if(!signal.aborted){setData({summary:checked,history,open});setConflict(false);}
      return;
    }
    throw Error('The correspondence changed while loading. Refresh the log.');
  }
  useEffect(()=>{if(requestTarget)run(refresh);},[api,requestTarget?.id,requestTarget?.sha256]);
  function more(kind){
    run(async signal=>{
      const field=kind==='open-requests'?'open':'history',before=data[field].nextBeforeRevision;
      const r=await page(kind,before,signal),check=await head(signal);
      if(check.latestSha256!==data.summary.latestSha256)throw Error('The register changed. Refresh before loading earlier records.');
      if(!signal.aborted)setData(d=>({...d,[field]:{items:[...d[field].items,...r.items],nextBeforeRevision:r.nextBeforeRevision}}));
    });
  }
  const targetOpen=form?.kind!=='reply'||data?.open.items.some(r=>r.id===form.request.id&&r.sha256===form.request.sha256);
  function save(ev){
    ev.preventDefault();run(async signal=>{
      if(!pending.current){
        if(conflict||!targetOpen)return;
        const body={expectedRevision:data.summary.revision,expectedSha256:data.summary.latestSha256,submissionSha256:submission.sha256,
          ...correspondenceFields(form,submission,form.request,today)};
        pending.current={key:crypto.randomUUID(),body:JSON.stringify(body),revision:data.summary.revision+1};
      }
      const command=pending.current;let sending=false;
      try{
        const session=await api.request('/auth/session',{signal});
        if(!sameReviewScope(ctx,session?.context)||!session.csrfToken)throw Error('Reopen this submission in the current workspace.');
        sending=true;
        const r=await api.request(path,{method:'POST',signal,headers:{'content-type':'application/json','x-csrf-token':session.csrfToken,
          'idempotency-key':command.key},body:command.body});
        const saved=await verifyCorrespondence(r?.event,submission);
        if(saved.revision!==command.revision||saved.kind!==form.kind||saved.actor!==ctx.subject||saved.requestId!==(form.request?.id??null)||
          form.request&&(saved.requestSha256!==form.request.sha256||saved.requestRevision!==form.request.revision))
          throw Error('Retry the exact save to confirm this correspondence.');
        if(signal.aborted)return;
        pending.current=null;setUncertain(false);setForm(null);setData(null);setMessage(correspondenceNames[saved.kind]+' recorded.');
        if(requestTarget&&onReplyRecorded){onReplyRecorded(saved);return;}
      }catch(e){
        if(signal.aborted)return;
        if(e.status===409){pending.current=null;setUncertain(false);setConflict(true);throw Error('The correspondence changed. Refresh the log and check outstanding requests before saving.');}
        if(sending&&(!e.status||e.status>=500))setUncertain(true);else if(!uncertain)pending.current=null;throw e;
      }
      await refresh(signal);
    });
  }
  return <section className="card padded" aria-label={requestTarget?'Selected information request':'Carrier correspondence'}><h5>{requestTarget?'Selected information request':'Carrier correspondence'}</h5>
    <p>Record exchanges that already took place with the carrier.</p>
    <button className="button secondary" disabled={busy||uncertain} onClick={()=>run(refresh)}>{data?'Refresh correspondence log':'Open correspondence log'}</button>
    {busy&&<p role="status">Checking correspondence…</p>}{error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
    {data&&<>
      {!requestTarget&&<h6>Outstanding requests · {data.summary.openCount}</h6>}
      {data.open.items.length>0?<ul>{data.open.items.map(e=><li key={e.id}><strong>{e.sourceReference}</strong> · {e.note}
        <p>Request {e.revision} · {e.observedDate}{e.dueDate?' · Due '+e.dueDate:''}</p>
        {write&&!form&&<button className="button secondary" disabled={busy} onClick={()=>start('reply',e)}>Record reply to request {e.revision}</button>}</li>)}</ul>:
        <p>{requestTarget?'This request is no longer outstanding. Refresh the queue.':'No outstanding requests.'}</p>}
      {data.open.nextBeforeRevision&&<button className="button secondary" disabled={busy||uncertain} onClick={()=>more('open-requests')}>Load earlier open requests</button>}
      {!requestTarget&&write&&!form&&<div className="row-actions"><button className="button secondary" disabled={busy} onClick={()=>start('acknowledgment')}>Record acknowledgment</button>
        <button className="button secondary" disabled={busy} onClick={()=>start('information_request')}>Record information request</button></div>}
      {!requestTarget&&<><h6>Recorded exchanges</h6>{data.history.items.length?<ol>{data.history.items.map(e=><Entry key={e.sha256} e={e}/>)}</ol>:<p>No correspondence has been recorded.</p>}
      {data.history.nextBeforeRevision&&<button className="button secondary" disabled={busy||uncertain} onClick={()=>more('history')}>Load earlier exchanges</button>}</>}
    </>}
    {form&&<form className="protected-form" onSubmit={save}><fieldset disabled={busy||uncertain||conflict||!targetOpen}>
      <legend>{correspondenceNames[form.kind]}{form.request?' for request '+form.request.revision+' · '+form.request.sourceReference:''}</legend>
      <label>Correspondence date<input type="date" required min={form.request?.observedDate??submission.submittedDate} max={today} value={form.observedDate} onChange={e=>update('observedDate',e.target.value)}/></label>
      <p>Reporting time zone · {submission.timeZone}</p>
      {form.kind==='information_request'&&<label>Due date (optional)<input type="date" min={form.observedDate} value={form.dueDate} onChange={e=>update('dueDate',e.target.value)}/></label>}
      <label>Correspondence evidence reference<input required maxLength={200} value={form.sourceReference} onChange={e=>update('sourceReference',e.target.value)}/></label>
      <label>Correspondence notes<textarea required maxLength={2000} value={form.note} onChange={e=>update('note',e.target.value)}/></label>
    </fieldset>
      {!targetOpen&&data&&<p>The request is no longer in the loaded outstanding list. Check earlier open requests or select another request.</p>}
      <button className="button primary" disabled={busy||!uncertain&&(conflict||!targetOpen)}>{uncertain?'Retry exact correspondence save':'Save correspondence record'}</button>
      {!uncertain&&<button type="button" className="text-button" disabled={busy} onClick={()=>{setForm(null);setError('');setConflict(false);}}>Cancel entry</button>}
    </form>}
  </section>;
}
