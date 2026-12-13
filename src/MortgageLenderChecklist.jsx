import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {checklistCommand} from './lib/mortgage-lender-checklist.mjs';
import {validMortgageChange} from './lib/mortgage-case.mjs';
import {canonicalReportJson} from './lib/retained-report-hash.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import MortgageDocumentIssues from './MortgageDocumentIssues.jsx';

const blank=()=>({action:'request_document',documentName:'',ownerName:'',requestedDate:'',dueDate:'',sourceReference:''});
export function ChecklistSummary({state}){
  return <p>As of {state.asOfDate} · {state.timeZone} · {state.openCount} outstanding · {state.overdueCount} overdue · {state.completedCount} completed</p>;
}
export default function MortgageLenderChecklist({api,ctx,path,claim,report,reload,onFailure,focusItemId}){
  const action=useAmendmentAction({api,ctx,path,onFailure}),[draft,setDraft]=useState(blank),[edit,setEdit]=useState(null);
  const checklist=report.documentChecklist,job={id:claim.jobId},collect=report.canManageChecklist;
  function save(e,form,item=null){
    e.preventDefault();
    action.commit(()=>checklistCommand(report,form,item),(response,command)=>{
      const event=response?.event,{action:kind,expectedRevision,expectedSha256,...data}=command;
      return validMortgageChange(event,claim,report.caseId)&&event.action===kind&&event.revision===expectedRevision+1&&event.previousSha256===expectedSha256&&
        Object.keys(data).every(k=>canonicalReportJson(data[k])===canonicalReportJson(event.data[k]));
    },async(_,signal)=>{setDraft(blank());setEdit(null);await reload(signal);},reload);
  }
  return <section aria-label="Lender document checklist"><h5>Lender document checklist</h5>
    <ChecklistSummary state={checklist}/>{action.error&&<p role="alert">{action.error}</p>}
    {checklist.items.filter(r=>!focusItemId||r.itemId===focusItemId).map(r=><article key={r.itemId} aria-label={'Lender document '+r.documentName}><h6>{r.documentName}</h6>
      <p><strong>{r.status==='completed'?'Completed':r.status==='needs_correction'?'Needs correction':r.overdue?'Overdue':'Outstanding'}</strong>
        {r.status==='needs_correction'&&r.overdue?' · Overdue':''} · {r.ownerName} · {r.dueDate?'Due '+r.dueDate:'Due date not stated'}</p>
      <p>{r.requestedDate?'Requested '+r.requestedDate:'Request date not stated'} · {r.sourceReference}</p>
      {r.latestRevision&&<p>Revised · {r.latestRevision.reason} · {r.latestRevision.sourceReference} · {r.latestRevision.actor}</p>}
      {r.completion&&<><p>Received {r.completion.completedDate} · Recorded by {r.completion.actor}</p>
        {r.completion.evidence.kind==='external_reference'&&!r.completion.evidence.sha256?<p>External evidence {r.completion.evidence.reference}</p>:
          <SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={r.completion.evidence} downloadLabel="Download lender document version"/>}</>}
      {report.packets&&<MortgageDocumentIssues {...{api,ctx,path,claim,report,reload,onFailure}} item={r}/>}
      {collect&&!edit&&r.status==='outstanding'&&<div className="row-actions">
        <button type="button" disabled={action.locked} className="text-button" onClick={()=>setEdit({action:'revise_document_request',itemId:r.itemId,ownerName:r.ownerName,dueDate:r.dueDate??'',reason:'',sourceReference:''})}>Revise document request</button>
        <button type="button" disabled={action.locked} className="button secondary" onClick={()=>setEdit({action:'complete_document',itemId:r.itemId,completedDate:'',evidence:{kind:'external_reference',reference:'',sha256:''}})}>Complete document request</button>
      </div>}
      {collect&&edit?.itemId===r.itemId&&r.status==='outstanding'&&<form className="protected-form" onSubmit={e=>save(e,edit,r)}>
        <fieldset disabled={action.locked}><legend>{edit.action==='complete_document'?'Document received':'Revise lender instruction'} · {r.documentName}</legend>
          {edit.action==='revise_document_request'?<>
            <label>Revised document owner<input required maxLength={200} value={edit.ownerName} onChange={e=>setEdit({...edit,ownerName:e.target.value})}/></label>
            <label>Revised document due date<input type="date" min={r.requestedDate||undefined} value={edit.dueDate} onChange={e=>setEdit({...edit,dueDate:e.target.value})}/></label>
            <label>Revision reason<input required maxLength={500} value={edit.reason} onChange={e=>setEdit({...edit,reason:e.target.value})}/></label>
            <label>Revised request source<input required maxLength={200} value={edit.sourceReference} onChange={e=>setEdit({...edit,sourceReference:e.target.value})}/></label>
          </>:<>
            <label>Document received date<input type="date" required min={r.requestedDate||undefined} max={checklist.asOfDate} value={edit.completedDate} onChange={e=>setEdit({...edit,completedDate:e.target.value})}/></label>
            <SignatureEvidenceFields {...{api,ctx,job}} draft={edit} setDraft={setEdit} label="Lender document evidence source" requireExternalHash={false}
              documentLabel="Lender job document" versionLabel="Lender document version"/>
          </>}
        </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact checklist change':edit.action==='complete_document'?'Save document completion':'Save revised request'}</button>
        <button type="button" disabled={action.locked} className="text-button" onClick={()=>setEdit(null)}>Cancel checklist change</button>
      </form>}
    </article>)}
    {collect&&!edit&&!focusItemId&&<form className="protected-form" onSubmit={e=>save(e,draft)}><fieldset disabled={action.locked}><legend>Requested lender document</legend>
      <label>Document requested<input required maxLength={200} value={draft.documentName} onChange={e=>setDraft({...draft,documentName:e.target.value})}/></label>
      <label>Responsible person or desk<input required maxLength={200} value={draft.ownerName} onChange={e=>setDraft({...draft,ownerName:e.target.value})}/></label>
      <label>Lender request date<input type="date" max={checklist.asOfDate} value={draft.requestedDate} onChange={e=>setDraft({...draft,requestedDate:e.target.value})}/></label>
      <label>Document due date<input type="date" min={draft.requestedDate||undefined} value={draft.dueDate} onChange={e=>setDraft({...draft,dueDate:e.target.value})}/></label>
      <label>Lender request source<input required maxLength={200} value={draft.sourceReference} onChange={e=>setDraft({...draft,sourceReference:e.target.value})}/></label>
    </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact document request':'Add lender document request'}</button></form>}
  </section>;
}
