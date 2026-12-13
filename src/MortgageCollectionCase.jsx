import React,{useEffect,useState} from 'react';
import {checkKinds} from './lib/held-checks.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {openMortgageCommand,validMortgageHistory,validMortgageOpening,validMortgagePage,validMortgageReport} from './lib/mortgage-case.mjs';
import MortgageEndorsements from './MortgageEndorsements.jsx';
import MortgageLenderChecklist from './MortgageLenderChecklist.jsx';
import MortgageLenderPackets from './MortgageLenderPackets.jsx';
import MortgageCustody from './MortgageCustody.jsx';
import MortgageDraws from './MortgageDraws.jsx';
import MortgageInstrumentStatus from './MortgageInstrumentStatus.jsx';
import {useAmendmentAction} from './useAmendmentAction.mjs';

function PinnedCheck({check}){
  return <details><summary>Held check source at opening</summary>
    <p>{checkKinds[check.kind]} · {check.checkReference} · {check.checkDate} · Holder {check.holder}</p>
    <p>Check source {check.sourceReference} · Original check {signedDollars(check.faceCents)} · Released before opening {signedDollars(check.releasedCents)}</p>
    <p>Check {check.checkId} · Revision {check.revision} · Evidence SHA-256 <code>{check.sha256}</code></p>
  </details>;
}
export function MortgageCaseBrowser({api,ctx,claim,onOpen,onFailure}){
  const path='/v1/claims/'+encodeURIComponent(claim.id)+'/mortgage-cases';
  const [page,setPage]=useState(null),[cursors,setCursors]=useState([null]);
  const action=useAmendmentAction({api,ctx,onFailure,path});
  function browse(next){
    action.run(async signal=>{
      const after=next.at(-1),q=new URLSearchParams({limit:'25'});if(after)q.set('afterId',after);
      const data=await api.request(path+'?'+q,{signal});
      if(!validMortgagePage(data,claim,after))throw Error('The mortgage case list could not be verified. Reload the register.');
      if(!signal.aborted){setPage(data);setCursors(next);}
    });
  }
  return <section aria-label="Mortgage case list">
    <button type="button" className="button secondary" disabled={action.busy} onClick={()=>browse([null])}>{page?'Refresh mortgage cases':'Browse mortgage cases'}</button>
    {action.error&&<p role="alert">{action.error}</p>}
    {page&&<><h4>Mortgage collection cases</h4>{!page.items.length&&<p>No mortgage cases on this page.</p>}
      {page.items.map(c=><article key={c.caseId}><h5>{c.heldCheck.checkReference}</h5><p>{c.payerName} · Held at opening {signedDollars(c.heldCheck.remainingCents)}</p>
        <button type="button" className="text-button" disabled={action.busy} onClick={()=>onOpen(c.caseId)}>Open mortgage case {c.heldCheck.checkReference}</button></article>)}
      <nav aria-label="Mortgage case pages"><button type="button" className="text-button" disabled={action.busy||cursors.length===1} onClick={()=>browse(cursors.slice(0,-1))}>Previous mortgage cases</button>
        <button type="button" className="text-button" disabled={action.busy||!page.nextAfterId} onClick={()=>browse([...cursors,page.nextAfterId])}>Next mortgage cases</button></nav></>}
  </section>;
}
export default function MortgageCollectionCase({api,ctx,claim,job,check,initialOpen,onInstrumentStatus,onCaseOpened,onFailure}){
  const path='/v1/claims/'+encodeURIComponent(claim.id)+'/held-checks/'+encodeURIComponent(check.checkId)+'/mortgage-case';
  const [report,setReport]=useState(null),[form,setForm]=useState({payerName:'',payerSourceReference:''}),[history,setHistory]=useState(null);
  const action=useAmendmentAction({api,ctx,path,onFailure});
  async function load(signal){
    const result=await api.request(path,{signal});
    if(!validMortgageReport(result,claim,check))throw Error('The mortgage case and its held check could not be verified.');
    if(!signal.aborted){setReport(result);setHistory(null);if(result.instrumentStatus&&result.currentCheck.sha256===check.sha256)onInstrumentStatus?.(result.instrumentStatus);}
  }
  useEffect(()=>{if(initialOpen)action.run(load);},[initialOpen]);
  function save(e){
    e.preventDefault();
    action.commit(()=>openMortgageCommand(report,form),r=>validMortgageOpening(r?.event,claim,check.checkId)&&
      r.event.data.heldCheck.sha256===report.currentCheck.sha256&&r.event.data.payerName===form.payerName.trim()&&
      r.event.data.payerSourceReference===form.payerSourceReference.trim(),async(_,signal)=>{await load(signal);await onCaseOpened?.(signal);},load);
  }
  function browse(){
    action.run(async signal=>{
      const before=history?.nextBeforeRevision;
      const page=await api.request(path+'/history'+(before?'?beforeRevision='+before:''),{signal});
      const prior=before??report.revision+1,expected=before?history.items.at(-1).previousSha256:report.sha256;
      if(!validMortgageHistory(page,claim,check.checkId,prior,expected))throw Error('Refresh the mortgage case before reviewing its current history.');
      if(!signal.aborted)setHistory({...page,items:[...(before?history.items:[]),...page.items]});
    });
  }
  const item=report?.case,current=report?.currentCheck;
  return <section className="card padded" aria-label="Mortgage collection case"><h4>Mortgage collection case</h4>
    <button type="button" className="button secondary" disabled={action.locked} onClick={()=>action.run(load)}>{report?'Refresh mortgage case':'Open mortgage case'}</button>
    {action.busy&&<p role="status">Checking mortgage case evidence…</p>}{action.error&&<p role="alert">{action.error}</p>}
    {current&&<p>{job.number} · {job.name} · {current.checkReference} · Held now {signedDollars(current.remainingCents)} · Current check revision {current.revision}</p>}
    {item?<><h5>Case opening</h5><p>Payer {item.payerName} · Payer source {item.payerSourceReference}</p>
      <p>Held when opened {signedDollars(item.heldCheck.remainingCents)} · Holder {item.heldCheck.holder}</p>
      {item.purpose==='reconcile_prior_release'&&<p>Opened to reconcile previously recorded releases.</p>}
      <p>Opened by {item.openedBy} · {new Date(item.openedAt).toLocaleString()}</p><PinnedCheck check={item.heldCheck}/>
      {report.endorsements&&<MortgageEndorsements {...{api,ctx,path,claim,report,onFailure}} reload={load}/>}
      {report.documentChecklist&&<MortgageLenderChecklist {...{api,ctx,path,claim,report,onFailure}} reload={load}/>}
      {report.packets&&<MortgageLenderPackets {...{api,ctx,path,claim,report,onFailure}} reload={load}/>}
      {report.custody&&<MortgageCustody {...{api,ctx,path,claim,report,onFailure}} reload={load}/>}
      {report.draws&&<MortgageDraws {...{api,ctx,path,claim,report,onFailure}} reload={load}/>}
      {report.instrumentStatus&&<MortgageInstrumentStatus {...{api,ctx,path,claim,report,onFailure}} reload={load}/>}
      {!history&&<button type="button" disabled={action.locked} className="text-button" onClick={browse}>View mortgage case history</button>}
      {history&&<><ol aria-label="Mortgage case history">{history.items.map(e=><li key={e.id}>
        {e.action==='open'?<>Case opened by {e.actor} · {e.data.payerName} · {e.data.payerSourceReference} · {signedDollars(e.data.heldCheck.remainingCents)}</>:
          e.action==='require_endorsement'?<>Endorsement required · {e.data.payeeName} · {e.data.instructionSource} · {e.actor}</>:
          e.action==='record_endorsement'?<>Endorsement recorded · {e.data.signerName} · {e.data.endorsementDate} · {e.data.evidence.reference??e.data.evidence.versionId} · {e.actor}</>:
          e.action==='retract_endorsement'?<>Endorsement retracted · {e.data.reason} · {e.data.sourceReference} · {e.actor}</>:
          e.action==='request_document'?<>Document requested · {e.data.documentName} · {e.data.ownerName} · {e.data.dueDate??'Due date not stated'} · {e.data.sourceReference}</>:
          e.action==='revise_document_request'?<>Document request revised · {report.documentChecklist?.items.find(r=>r.itemId===e.data.itemId)?.documentName} · {e.data.ownerName} · {e.data.reason} · {e.data.sourceReference}</>:
          e.action==='complete_document'?<>Document received · {report.documentChecklist?.items.find(r=>r.itemId===e.data.itemId)?.documentName} · {e.data.completedDate} · {e.data.evidence.reference??e.data.evidence.versionId}</>:
          e.action==='deliver_packet'?<>Lender packet delivered · {e.data.recipientName} · {e.data.deliveredDate} · {e.data.deliveryReference} · {e.data.documents.map(d=>d.documentName).join(', ')}</>:
          e.action==='void_packet_observation'?<>Delivery observation voided · {e.data.reason} · {e.data.sourceReference}</>:
          e.action==='report_document_issue'?<>Lender reported {e.data.kind} document · {report.documentChecklist?.items.find(r=>r.itemId===e.data.itemId)?.documentName} · {e.data.reportedDate} · {e.data.reason} · {e.data.sourceReference}</>:
          e.action==='correct_lender_document'?<>Lender document corrected · {report.documentChecklist?.items.find(r=>r.itemId===e.data.itemId)?.documentName} · {e.data.correctedDate} · {e.data.reason}</>:
          e.action==='transfer_custody'?<>Physical handoff · {e.data.releasedBy} to {e.data.receivedBy} · {e.data.transferredAt} · {e.data.sourceReference}</>:
          e.action==='void_custody_handoff'?<>Physical handoff voided · {e.data.reason} · {e.data.sourceReference}</>:
          ['record_draw_terms','revise_draw_terms'].includes(e.action)?<>Lender draw terms · {report.draws?.items.find(r=>r.drawId===e.data.drawId)?.drawReference} · {e.data.lenderName} · {signedDollars(e.data.maximumCents)} · {e.data.sourceReference}</>:
          ['schedule_inspection','reschedule_inspection'].includes(e.action)?<>Inspection appointment · {e.data.drawReference} · {e.data.inspectionReference} · {e.data.scheduledAt??e.data.scheduledDate} · {e.data.sourceReference}</>:
          e.action==='record_inspection_outcome'?<>Inspection outcome · {e.data.outcome.replaceAll('_',' ')} · Appointment revision {e.data.appointment.revision} · {e.data.reportedBy} · {e.data.findings}</>:
          e.action==='retract_inspection_outcome'?<>Inspection outcome retracted · {e.data.reason} · {e.data.sourceReference}</>:
          e.action==='match_draw_release'?<>Draw release matched · {e.data.drawReference} · {e.data.release.releaseReference} · {signedDollars(e.data.amountCents)} · {e.data.kind}</>:
          e.action==='void_draw_match'?<>Draw release match voided · {e.data.reason} · {e.data.sourceReference}</>:
          e.action==='record_check_stop'?<>Check stop · {e.data.stopDate} · {e.data.reason} · {e.data.evidence.reference??e.data.evidence.versionId}</>:
          e.action==='link_replacement_check'?<>Reissued check · {e.data.instrument.checkReference} · {e.data.sourceReference}</>:
          ['void_check_stop','void_replacement_link'].includes(e.action)?<>Instrument correction · {e.data.reason} · {e.data.sourceReference??e.data.evidence?.reference??e.data.evidence?.versionId}</>:
          <>Requirement withdrawn · {report.endorsements?.items.find(item=>item.payeeId===e.data.payeeId)?.payeeName} · {e.data.reason} · {e.data.sourceReference} · {e.actor}</>}
        {' · '}<code>{e.sha256}</code></li>)}</ol>
        {history.nextBeforeRevision&&<button type="button" disabled={action.locked} className="text-button" onClick={browse}>Load earlier mortgage case history</button>}</>}
    </>:report&&<><p>No mortgage collection case has been opened for this check.</p>
      {(report.canOpen||report.canOpenForReconciliation)&&job.state!=='archived'&&ctx.grants.includes('claim-collections:write')?<form className="protected-form" onSubmit={save}>
        <fieldset disabled={action.locked}><legend>Open a case for {current.checkReference}</legend>
          <label>Payer on held check<input required maxLength={200} value={form.payerName} onChange={e=>setForm({...form,payerName:e.target.value})}/></label>
          <label>Payer source reference<input required maxLength={200} value={form.payerSourceReference} onChange={e=>setForm({...form,payerSourceReference:e.target.value})}/></label>
        </fieldset>
        <button type="submit" className="button primary" disabled={action.busy}>{action.uncertain?'Retry exact mortgage case opening':report.canOpenForReconciliation?'Open case to reconcile prior releases':'Save mortgage collection case'}</button>
      </form>:current.remainingCents==='0'&&<p>The recorded check has been fully released.</p>}</>}
  </section>;
}
