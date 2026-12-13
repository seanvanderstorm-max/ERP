import {localCalendarDay} from './lib/workspace-overview.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {scopeLineLabel} from './lib/claim-roof-location.mjs';
import {questionFacts,resolutionFacts,validQuestionPage} from './lib/claim-worksheet-questions.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';

const blank={lineKey:'',ownerName:'',dueDate:'',question:''};
function SourceRow({row}){
  return <p>Carrier {row.carrier?signedDollars(row.carrier.amountCents)+' · '+row.carrier.description:'No line'} · Contractor {row.contractor?signedDollars(row.contractor.amountCents)+' · '+row.contractor.description:'No line'}</p>;
}
export default function WorksheetClarifications({api,ctx,claim,archived,onFailure}){
  const path='/v1/claims/'+encodeURIComponent(claim.id)+'/worksheet-clarifications';
  const [report,setReport]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[filter,setFilter]=useState('');
  const [draft,setDraft]=useState(blank),[uncertain,setUncertain]=useState(false),active=useRef(null),pending=useRef(null);
  const [resolution,setResolution]=useState(null);
  useEffect(()=>()=>{active.current?.abort();},[api,path]);
  const write=ctx.grants.includes('claims:write')&&!archived,locked=busy||uncertain;
  async function run(work){
    if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');
    try{await work(ctrl.signal);}catch(err){
      if(!ctrl.signal.aborted){setError(err.message||'Unable to open worksheet questions.');if(err.status===401||err.status===403)onFailure?.(err);}
    }finally{if(active.current===ctrl){active.current=null;if(!ctrl.signal.aborted)setBusy(false);}}
  }
  async function load(signal,status=filter,more=false){
    const before=more?report?.nextBeforeRevision:null,params=new URLSearchParams();
    if(status)params.set('status',status);if(before)params.set('beforeRevision',before);
    const page=await api.request(path+(params.size?'?'+params:''),{signal});
    if(!validQuestionPage(page,before))throw Error('The worksheet questions could not be verified.');
    if(before&&page.sha256!==report.sha256)throw Error('The questions changed while paging. Refresh to see current answers.');
    if(!signal.aborted){setReport(more?{...page,items:[...report.items,...page.items]}:page);setFilter(status);}
  }
  function submit(action){
    run(async signal=>{
      if(!pending.current){
        const facts=action==='resolve'?resolutionFacts(report,resolution):questionFacts(report,draft);
        pending.current={id:crypto.randomUUID(),revision:report.revision,action:facts.action,
          questionId:facts.questionId,
          body:JSON.stringify({...facts,expectedRevision:report.revision,expectedSha256:report.sha256})};
      }
      const cmd=pending.current;let sent=false;
      try{
        const auth=await api.request('/auth/session',{signal});
        if(!sameReviewScope(ctx,auth?.context)||!auth.csrfToken)throw Error('Your workspace changed. Reopen this claim.');
        sent=true;
        const result=await api.request(path,{method:'POST',signal,body:cmd.body,headers:{'content-type':'application/json',
          'x-csrf-token':auth.csrfToken,'idempotency-key':cmd.id}});
        if(!result?.event?.sha256||result.event.revision!==cmd.revision+1||result.event.action!==cmd.action||
          (cmd.questionId&&result.event.questionId!==cmd.questionId))throw Error('Retry to confirm the recorded question.');
      }catch(err){
        if(signal.aborted)return;
        if(sent&&(!err.status||err.status>=500))setUncertain(true);
        else if(err.status===409){pending.current=null;setUncertain(false);await load(signal);throw Error('The worksheet questions changed. Review the refreshed sources and retry.');}
        else if(!uncertain)pending.current=null;
        throw err;
      }
      if(signal.aborted)return;
      pending.current=null;setUncertain(false);
      if(cmd.action==='resolve')setResolution(null);else setDraft(blank);
      await load(signal);
    });
  }
  return <section aria-label="Worksheet clarification questions"><h4>Worksheet clarification questions</h4>
    <button type="button" className="button secondary" disabled={locked} onClick={()=>run(load)}>{report?'Refresh worksheet questions':'Open worksheet questions'}</button>
    {busy&&<p role="status">Loading questions…</p>}{error&&<p role="alert">{error}</p>}
    {report&&<><p>Open questions {report.openCount}</p>
      <label>Question status<select aria-label="Question status" disabled={locked||Boolean(resolution)} value={filter} onChange={e=>{const status=e.target.value;run(signal=>load(signal,status));}}>
        <option value="">All questions</option><option value="open">Open</option><option value="resolved">Resolved</option></select></label>
      {report.superseded&&<p>The worksheet cites earlier source revisions. Prepare the current worksheet before adding a question.</p>}
      {write&&!resolution&&report.worksheet&&!report.superseded&&report.lineCandidates.length>0&&<form className="protected-form" onSubmit={e=>{e.preventDefault();submit('ask');}}>
        <fieldset disabled={locked}><legend>Ask about worksheet revision {report.worksheet.revision}</legend>
          <label>Worksheet line<select aria-label="Worksheet line" required value={draft.lineKey} onChange={e=>setDraft({...draft,lineKey:e.target.value})}>
            <option value="">Select a variance line</option>{report.lineCandidates.map(c=><option key={c.key} value={c.key}>{scopeLineLabel(c.line)}</option>)}
          </select></label>
          <label>Question owner<input required maxLength={160} value={draft.ownerName} onChange={e=>setDraft({...draft,ownerName:e.target.value})}/></label>
          <label>Question due date<input type="date" required value={draft.dueDate} onChange={e=>setDraft({...draft,dueDate:e.target.value})}/></label>
          <label>Worksheet question<input required maxLength={1000} value={draft.question} onChange={e=>setDraft({...draft,question:e.target.value})}/></label>
          <button className="button primary">Record worksheet question</button>
        </fieldset></form>}
      {!report.items.length&&<p>No worksheet questions match this view.</p>}
      {report.items.map(q=><article key={q.id} aria-label={'Worksheet question '+scopeLineLabel(q.line.line)}>
        <h5>{scopeLineLabel(q.line.line)}</h5><p><strong>{q.status==='resolved'?'Resolved':'Open'}</strong> · {q.ownerName} · Due {q.dueDate}</p>
        <p>{q.question}</p><p>Worksheet revision {q.worksheet.revision} · Asked by {q.askedBy} · {new Date(q.askedAt).toLocaleString()}</p>
        <details><summary>Question source</summary><SourceRow row={q.line.line}/><p>Worksheet SHA-256 {q.worksheet.sha256}</p></details>
        {q.resolution&&<section aria-label="Clarification evidence"><h6>Clarification evidence</h6>
          <p>{q.resolution.answer}</p><p>Evidence dated {q.resolution.evidenceDate} · {q.resolution.evidenceReference}</p>
          <p>Resolved by {q.resolution.resolvedBy} · {new Date(q.resolution.resolvedAt).toLocaleString()}</p></section>}
        {write&&q.status==='open'&&!resolution&&<button type="button" disabled={locked} className="button secondary"
          onClick={()=>setResolution({questionId:q.id,questionSha256:q.sha256,evidenceDate:'',evidenceReference:'',answer:''})}>Resolve worksheet question</button>}
        {write&&q.status==='open'&&resolution?.questionId===q.id&&<form className="protected-form" onSubmit={e=>{e.preventDefault();submit('resolve');}}>
          <fieldset disabled={locked}><legend>Resolve this worksheet question</legend>
            <label>Evidence date<input type="date" required max={localCalendarDay()} value={resolution.evidenceDate}
              onChange={e=>setResolution({...resolution,evidenceDate:e.target.value})}/></label>
            <label>Evidence reference<input required maxLength={200} value={resolution.evidenceReference}
              onChange={e=>setResolution({...resolution,evidenceReference:e.target.value})}/></label>
            <label>Clarification answer<input required maxLength={1000} value={resolution.answer}
              onChange={e=>setResolution({...resolution,answer:e.target.value})}/></label>
            <button className="button primary">Save clarification evidence</button>
          </fieldset></form>}
      </article>)}
      {resolution&&<button type="button" disabled={locked} className="text-button" onClick={()=>setResolution(null)}>Cancel clarification answer</button>}
      {report.nextBeforeRevision&&<button type="button" className="button secondary" disabled={locked} onClick={()=>run(signal=>load(signal,filter,true))}>Load earlier questions</button>}
    </>}
    {uncertain&&<button type="button" className="button secondary" disabled={busy} onClick={()=>submit(pending.current?.action)}>Retry exact worksheet question</button>}
  </section>;
}
