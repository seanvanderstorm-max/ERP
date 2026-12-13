import React,{useState} from 'react';
import {followupCommand} from './lib/collection-dispute-followup.mjs';
import {same,validPin} from './lib/collection-applications.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

function AssignmentFacts({entry}){
  return <><p>Owner {entry.ownerName} · Due {entry.dueDate}</p>
    <p style={{whiteSpace:'pre-wrap'}}>Evidence requested · {entry.evidenceRequest}</p><p style={{whiteSpace:'pre-wrap'}}>Next action · {entry.nextAction}</p>
    {entry.reason&&<p>Revision reason · {entry.reason}</p>}
    <p>Recorded by {entry.actor} · {new Date(entry.createdAt).toLocaleString()}</p></>;
}
export default function CollectionDisputeFollowup({api,ctx,path,detail,onFailure,refresh}){
  const d=detail.dispute,latest=d.followups?.current,action=useAmendmentAction({api,ctx,path:path+'/'+d.disputeId,onFailure}),[draft,setDraft]=useState(null);
  function start(){setDraft({ownerName:latest?.ownerName??'',nextAction:latest?.nextAction??'',evidenceRequest:latest?.evidenceRequest??'',dueDate:latest?.dueDate??'',reason:''});}
  const set=(key,v)=>setDraft(f=>({...f,[key]:v}));
  function save(e){
    e.preventDefault();action.commit(()=>followupCommand(detail,draft),(response,c)=>{
      const e=response?.event;return validPin(e)&&e.action==='assign_followup'&&e.disputeId===d.disputeId&&e.jobId===d.jobId&&e.revision===c.expectedRevision+1&&e.previousSha256===c.expectedSha256&&
        ['ownerName','evidenceRequest','nextAction','dueDate','reason'].every(k=>same(e.data[k],c[k]))&&same(e.data.prior,latest?.event??null);
    },async(_,signal)=>{await refresh(signal);if(!signal.aborted)setDraft(null);},refresh);
  }
  return <section aria-label="Dispute follow-up"><h5>Dispute follow-up</h5>
    {latest?<section aria-label={d.status==='open'?'Current follow-up':'Last assigned follow-up'}><h6>{d.status==='open'?'Current follow-up':'Last assigned follow-up'}</h6><AssignmentFacts entry={latest}/></section>:<p>No follow-up assigned.</p>}
    {detail.canAssignFollowup&&!draft&&<button type="button" className="text-button" onClick={start}>{latest?'Revise dispute follow-up':'Assign dispute follow-up'}</button>}
    {draft&&detail.canAssignFollowup&&<form className="protected-form" onSubmit={save}><fieldset disabled={action.locked}><legend>{latest?'Revise assignment':'Assign this dispute'}</legend>
      <label>Collection owner<input required maxLength={200} value={draft.ownerName} onChange={e=>set('ownerName',e.target.value)}/></label>
      <label>Evidence requested<textarea required maxLength={1000} value={draft.evidenceRequest} onChange={e=>set('evidenceRequest',e.target.value)}/></label>
      <label>Next collection action<textarea required maxLength={1000} value={draft.nextAction} onChange={e=>set('nextAction',e.target.value)}/></label>
      <label>Follow-up due date<input required type="date" min={d.disputedDate} value={draft.dueDate} onChange={e=>set('dueDate',e.target.value)}/></label>
      {latest&&<label>Follow-up revision reason<input required maxLength={500} value={draft.reason} onChange={e=>set('reason',e.target.value)}/></label>}</fieldset>
      <button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact follow-up':'Save dispute follow-up'}</button>
      <button type="button" className="text-button" disabled={action.locked} onClick={()=>setDraft(null)}>Cancel follow-up edit</button></form>}
    {action.error&&<p role="alert">{action.error}</p>}
    {latest&&<details><summary>Follow-up assignment history</summary><ol aria-label="Follow-up assignment history">{d.followups.items.map(v=><li key={v.event.id}><strong>Assignment revision {v.event.revision}</strong><AssignmentFacts entry={v}/></li>)}</ol></details>}
  </section>;
}
