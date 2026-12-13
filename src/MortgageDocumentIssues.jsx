import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {citedPackets,documentIssueCommand} from './lib/mortgage-document-issues.mjs';
import {validMortgageChange} from './lib/mortgage-case.mjs';
import {canonicalReportJson} from './lib/retained-report-hash.mjs';
import {useAmendmentAction} from './useAmendmentAction.mjs';

export default function MortgageDocumentIssues({api,ctx,path,claim,item,report,reload,onFailure}){
  const [form,setForm]=useState(null),action=useAmendmentAction({api,ctx,path,onFailure});
  const job={id:claim.jobId},today=report.documentChecklist.asOfDate,active=item.issues?.find(i=>i.status==='open');
  const choices=form?.kind?citedPackets(item,report.packets,form.kind):[];
  function save(e){
    e.preventDefault();
    action.commit(()=>documentIssueCommand(report,item,form),(r,cmd)=>{
      const event=r?.event;if(!validMortgageChange(event,claim,report.caseId)||event.action!==cmd.action||event.revision!==cmd.expectedRevision+1||event.previousSha256!==cmd.expectedSha256)return false;
      const data=event.data;
      if(cmd.action==='correct_lender_document')return ['itemId','issueId','issueSha256','correctedDate','reason','evidence'].every(k=>canonicalReportJson(data[k])===canonicalReportJson(cmd[k]));
      return ['itemId','requestSha256','kind','reportedDate','reason','sourceReference'].every(k=>data[k]===cmd[k])&&
        (data.packet?.id??null)===cmd.packetId&&(data.packet?.sha256??null)===cmd.packetSha256;
    },async(_,signal)=>{setForm(null);await reload(signal);},reload);
  }
  return <>
    {item.issues?.map(issue=><details key={issue.issueId}><summary>{issue.kind==='missing'?'Missing document':'Rejected document'} · {issue.status==='open'?'Open':'Corrected'} · {issue.reportedDate}</summary>
      <p>{issue.reason} · {issue.sourceReference} · Recorded by {issue.actor}</p>
      {issue.packet&&<p>Cited delivery {report.packets.items.find(p=>p.packetId===issue.packet.id)?.deliveryReference} · <code>{issue.packet.sha256}</code></p>}
      {issue.originalCompletion&&<><p>Original document received {issue.originalCompletion.completedDate} · <code>{issue.originalCompletion.event.sha256}</code></p>
        {issue.originalCompletion.evidence.kind==='external_reference'&&!issue.originalCompletion.evidence.sha256?<p>{issue.originalCompletion.evidence.reference}</p>:
          <SignedEvidenceSource {...{api,ctx}} jobId={job.id} link={issue.originalCompletion.evidence} downloadLabel="Download original lender document"/>}</>}
      {issue.correction&&<p>Corrected {issue.correction.correctedDate} · {issue.correction.reason} · {issue.correction.evidence.reference??issue.correction.evidence.versionId} · {issue.correction.actor}</p>}
    </details>)}
    {action.error&&<p role="alert">{action.error}</p>}
    {!form&&report.canManageChecklist&&(active?
      <button type="button" className="button secondary" onClick={()=>setForm({action:'correct_lender_document',issueId:active.issueId,correctedDate:'',reason:'',evidence:{kind:'external_reference',reference:'',sha256:''}})}>Correct lender document</button>:
      <button type="button" className="text-button" onClick={()=>setForm({action:'report_document_issue',kind:'missing',packetId:'',reportedDate:'',reason:'',sourceReference:''})}>Record lender document issue</button>)}
    {form&&<form className="protected-form" onSubmit={save}><fieldset disabled={action.locked}><legend>{form.kind?'Reported lender issue':'Correct the reported document'} · {item.documentName}</legend>
      {form.kind?<><label>Lender issue type<select aria-label="Lender issue type" value={form.kind} onChange={e=>setForm({...form,kind:e.target.value,packetId:''})}>
        <option value="missing">Missing</option><option value="rejected" disabled={!citedPackets(item,report.packets,'rejected').length}>Rejected</option></select></label>
        <label>Packet cited by lender<select aria-label="Packet cited by lender" required={form.kind==='rejected'} value={form.packetId} onChange={e=>setForm({...form,packetId:e.target.value})}>
          <option value="">{form.kind==='missing'?'No identified delivery':'Select the delivery'}</option>
          {choices.map(p=><option key={p.packetId} value={p.packetId}>{p.deliveryReference} · {p.deliveredDate} · {p.recipientName}</option>)}</select></label>
        <label>Lender issue date<input type="date" required max={today} value={form.reportedDate} onChange={e=>setForm({...form,reportedDate:e.target.value})}/></label>
        <label>Lender issue reason<input required maxLength={500} value={form.reason} onChange={e=>setForm({...form,reason:e.target.value})}/></label>
        <label>Lender notice source<input required maxLength={200} value={form.sourceReference} onChange={e=>setForm({...form,sourceReference:e.target.value})}/></label>
      </>:<>
        <label>Document correction date<input type="date" required min={active?.reportedDate} max={today} value={form.correctedDate} onChange={e=>setForm({...form,correctedDate:e.target.value})}/></label>
        <label>Document correction reason<input required maxLength={500} value={form.reason} onChange={e=>setForm({...form,reason:e.target.value})}/></label>
        <SignatureEvidenceFields {...{api,ctx,job}} draft={form} setDraft={setForm} label="Corrected document evidence source" requireExternalHash={false}
          documentLabel="Lender job document" versionLabel="Lender document version"/>
      </>}
    </fieldset><button className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact lender issue entry':form.kind?'Save lender document issue':'Save corrected document'}</button>
      <button type="button" disabled={action.locked} className="text-button" onClick={()=>setForm(null)}>Cancel lender issue entry</button>
    </form>}
  </>;
}
