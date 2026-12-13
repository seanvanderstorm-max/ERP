import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {completionCommand} from './lib/depreciation-completion.mjs';
import {validDepreciationEvent} from './lib/depreciation-file.mjs';
import {canonicalReportJson} from './lib/retained-report-hash.mjs';
import {submissionCalendarDate} from './lib/supplement-submission.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

const statusLabel={outstanding:'Outstanding',completed:'Completed',withdrawn:'Withdrawn'};
const newItem=()=>({action:'require_evidence_item',itemName:'',requirementReference:'',ownerName:''});
function evidenceLabel(e){return e.kind==='job_document'?'Job document version '+e.versionId:e.reference;}
export function CompletionSummary({state}){
  return <p>Outstanding {state.outstandingCount} · Completed {state.completedCount} · Withdrawn {state.withdrawnCount}</p>;
}
export function CompletionSource({item}){
  return <><p>{statusLabel[item.status]} · {item.requirementReference}{item.ownerName?' · '+item.ownerName:''}</p>
    {item.completion&&<p>{evidenceLabel(item.completion.evidence)} · {item.completion.completedDate??'Completion date not stated'}
      {item.completion.note?' · '+item.completion.note:''}</p>}
    {item.withdrawal&&<p>Withdrawn · {item.withdrawal.reason} · {item.withdrawal.sourceReference}</p>}</>;
}
export default function DepreciationCompletion({api,ctx,claim,path,report,reload,onFailure}){
  const action=useAmendmentAction({api,ctx,path,onFailure}),list=report.completionChecklist,writable=report.canManageEvidence;
  const [requirement,setRequirement]=useState(newItem),[draft,setDraft]=useState(null),today=submissionCalendarDate(Date.now(),'America/Chicago');
  const put=(k,v)=>setDraft(d=>({...d,[k]:v}));
  function begin(type,item){setDraft({action:type,itemId:item.itemId,requirementSha256:item.requirement.sha256,completionSha256:item.completion?.event.sha256??null,
    reason:'',sourceReference:'',completedDate:'',note:'',evidence:{kind:'external_reference',reference:'',sha256:''}});}
  async function refresh(signal){setDraft(null);setRequirement(newItem());await reload(signal);}
  function save(e,form){
    e.preventDefault();action.commit(()=>completionCommand(report,form,today),(r,cmd)=>{
      const event=r?.event;
      return validDepreciationEvent(event,claim)&&event.action===cmd.action&&event.fileId===report.file.fileId&&event.revision===cmd.expectedRevision+1&&
        event.previousSha256===cmd.expectedSha256&&Object.keys(cmd).filter(k=>!['action','expectedRevision','expectedSha256'].includes(k))
          .every(k=>canonicalReportJson(cmd[k])===canonicalReportJson(event.data[k]));
    },async(_,signal)=>refresh(signal),refresh);
  }
  return <section aria-label="Depreciation completion evidence"><h4>Depreciation completion evidence</h4><CompletionSummary state={list}/>
    {action.error&&<p role="alert">{action.error}</p>}
    {writable&&!draft&&<form className="protected-form" onSubmit={e=>save(e,requirement)}><fieldset disabled={action.locked}><legend>Required item</legend>
      {[['itemName','Completion item name'],['requirementReference','Completion requirement source'],['ownerName','Completion item owner']].map(([field,label])=>
        <label key={field}>{label}<input maxLength={200} required={field!=='ownerName'} value={requirement[field]} onChange={e=>setRequirement({...requirement,[field]:e.target.value})}/></label>)}
    </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact requirement':'Add completion requirement'}</button></form>}
    {list.items.map(item=><article key={item.itemId} aria-label={'Completion item '+item.itemName}><h5>{item.itemName}</h5><CompletionSource item={item}/>
      {item.completion?.evidence.kind==='job_document'&&<SignedEvidenceSource {...{api,ctx}} jobId={claim.jobId} link={item.completion.evidence} downloadLabel="Download completion evidence"/>}
      {item.completionHistory.length>0&&<details><summary>Completion evidence history</summary>{item.completionHistory.map(h=><div key={h.event.id}>
        <p>{h.status} · {evidenceLabel(h.evidence)} · {h.completedDate??'Completion date not stated'} · {h.actor}{h.note?' · '+h.note:''}</p>
        {h.retraction&&<p>Retracted · {h.retraction.reason} · {h.retraction.sourceReference}</p>}
        {h.status==='retracted'&&h.evidence.kind==='job_document'&&<SignedEvidenceSource {...{api,ctx}} jobId={claim.jobId} link={h.evidence} downloadLabel="Download earlier completion evidence"/>}
      </div>)}</details>}
      {writable&&item.status!=='withdrawn'&&!draft&&<div className="row-actions">
        {item.completion?<button type="button" className="text-button" disabled={action.locked} onClick={()=>begin('retract_completion_evidence',item)}>Retract completion evidence</button>:
          <button type="button" className="text-button" disabled={action.locked} onClick={()=>begin('record_completion_evidence',item)}>Record completion evidence</button>}
        <button type="button" className="text-button" disabled={action.locked} onClick={()=>begin('withdraw_evidence_item',item)}>Withdraw evidence requirement</button></div>}
      {writable&&draft?.itemId===item.itemId&&<form className="protected-form" onSubmit={e=>save(e,draft)}><fieldset disabled={action.locked}><legend>{item.itemName}</legend>
        {draft.action==='record_completion_evidence'?<>
          <label>Completion evidence date<input type="date" max={today} value={draft.completedDate} onChange={e=>put('completedDate',e.target.value)}/></label>
          <label>Completion evidence note<input maxLength={500} value={draft.note} onChange={e=>put('note',e.target.value)}/></label>
          <SignatureEvidenceFields {...{api,ctx,draft,setDraft}} job={{id:claim.jobId}} label="Completion evidence source" requireExternalHash={false}
            documentLabel="Completion document" versionLabel="Completion document version"/></>:<>
          <label>Evidence correction reason<input required maxLength={500} value={draft.reason} onChange={e=>put('reason',e.target.value)}/></label>
          <label>Evidence correction source<input required maxLength={200} value={draft.sourceReference} onChange={e=>put('sourceReference',e.target.value)}/></label></>}
      </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact evidence entry':draft.action==='record_completion_evidence'?'Save completion evidence':
        draft.action==='retract_completion_evidence'?'Confirm evidence retraction':'Confirm requirement withdrawal'}</button>
      <button type="button" className="text-button" disabled={action.locked} onClick={()=>setDraft(null)}>Cancel evidence entry</button></form>}
    </article>)}
  </section>;
}
