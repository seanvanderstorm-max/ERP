import React,{useState} from 'react';
import {SignatureEvidenceFields,SignedEvidenceSource} from './AmendmentBase.jsx';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {amendmentText} from './lib/customer-amendments.mjs';
import {customerResponseCommand,decisionActions,decisionStatusNames,observedSignatureCommand,samePresentedOffer,validCustomerDecision,validDecisionPage} from './lib/amendment-decisions.mjs';
import {validPresentationPage} from './lib/amendment-presentations.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {determinationNames} from './lib/carrier-determination.mjs';

function DecisionFacts({event,api,ctx,job}){
  if(event.action==='replace_presentation')return <article aria-label={'Customer decision revision '+event.revision}><h6>Customer decision revision {event.revision}</h6>
    <p>Pending presentation replaced · {event.replacementReason}</p>
    <p>Replaces presentation receipt {event.replacesPresentation.revision} · Replacement receipt {event.presentation.revision}</p>
    <p>Customer-facing edition {event.edition.revision} · Presented file SHA-256 <code>{event.edition.contentSha256}</code></p>
    {event.counteroffer&&<p>Linked customer counteroffer revision {event.counteroffer.revision}</p>}<p>Recorded by {event.actor}</p></article>;
  const response=['decline','counteroffer','accept_counter_terms'].includes(event.action);
  return <article aria-label={'Customer decision revision '+event.revision}><h6>Customer decision revision {event.revision}</h6>
    <p>{decisionActions[event.action]} · {response?event.respondentName:event.signerName} · {response?event.responseDate:event.signedDate}</p>
    <p>Presentation receipt {event.presentation.revision} · Customer-facing edition {event.edition.revision}</p>
    <p>Presented file SHA-256 <code>{event.edition.contentSha256}</code></p>
    {response?<><p>Response reference · {event.sourceReference}</p>
      {event.counterTerms&&<p>Proposed terms · {event.counterTerms} · Proposed net change {event.proposedNetCents===null?'Not stated':signedDollars(event.proposedNetCents)}</p>}
      {event.supersedesCounteroffer&&<p>Replaces counteroffer revision {event.supersedesCounteroffer.revision}</p>}
      {event.counteroffer&&<p>Accepted counteroffer revision {event.counteroffer.revision} · {event.acceptanceNote}</p>}
      <p>Recorded by {event.actor}</p></>:<>
      <SignedEvidenceSource link={event.evidence} jobId={job.id} hashLabel="Signed evidence SHA-256" {...{api,ctx}}/>
      <p>Evidence recorded by {event.recordedBy}</p>
      {event.reviewNote&&<p>Reviewed by {event.actor} · {event.reviewNote}</p>}</>}
  </article>;
}
export default function AmendmentDecisions({api,ctx,path,amendment,job,write,review,onChanged,onFailure}){
  const endpoint=path+'/customer-decisions',flow=useAmendmentAction({api,ctx,path:endpoint,onFailure});
  const [report,setReport]=useState(null),[receipts,setReceipts]=useState(null),[draft,setDraft]=useState(null),[mode,setMode]=useState('');
  const [note,setNote]=useState(''),[lastAction,setLastAction]=useState(null);
  async function load(signal,more=false){
    const before=more?report.nextBeforeRevision:null,data=await api.request(endpoint+(before?'?beforeRevision='+before:''),{signal});
    if(!validDecisionPage(data,amendment,before)||before&&data.sha256!==report.sha256)throw Error('Refresh the customer decisions to read their current history.');
    if(!signal.aborted)setReport({...data,items:more?[...report.items,...data.items]:data.items});
  }
  async function receiptPage(signal,more=false){
    const before=more?receipts.nextBeforeRevision:null,p=await api.request(path+'/presentations'+(before?'?beforeRevision='+before:''),{signal});
    if(!validPresentationPage(p,amendment.amendmentId,before)||p.latest?.sha256!==report.currentPresentation?.sha256||
      before&&p.sha256!==receipts.sha256)throw Error('Refresh customer decisions to select the latest presentation records.');
    if(!signal.aborted)setReceipts({...p,items:more?[...receipts.items,...p.items]:p.items});
  }
  function record(action='record'){
    setMode(action);setReceipts(null);setDraft({receiptId:'',basis:report.sha256,signerName:'',signedDate:'',evidence:{kind:'external_reference',reference:'',sha256:''},
      respondentName:'',responseDate:'',sourceReference:'',counterTerms:'',proposedNet:''});
    flow.run(signal=>receiptPage(signal));
  }
  function close(){setMode('');setDraft(null);setNote('');setReceipts(null);}
  function save(action){
    setLastAction(action);
    flow.commit(()=>{
      if(action==='record_signature')return observedSignatureCommand(report,receipts?.items.find(r=>r.id===draft.receiptId),draft);
      if(['decline','counteroffer'].includes(action))return customerResponseCommand(report,receipts?.items.find(r=>r.id===draft.receiptId),draft,action);
      if(action==='accept_counter_terms'){
        if(report.sha256!==draft.basis||report.decisionStatus!=='counteroffer_pending')throw Error('Review the current pending counteroffer.');
        return {action,expectedRevision:report.revision,expectedSha256:report.sha256,note:amendmentText(note,500,'the counter terms acceptance note')};
      }
      if(report.sha256!==draft.basis||report.decisionStatus!=='awaiting_verification'||report.latest.recordedBy===ctx.subject)throw Error('Refresh and select signature evidence recorded by another staff member.');
      return {action,expectedRevision:report.revision,expectedSha256:report.sha256,reviewNote:amendmentText(note,500,'the signature review note')};
    },r=>validCustomerDecision(r?.event,amendment)&&r.event.action===action&&r.event.revision===report.revision+1,
    async(_,signal)=>{close();onChanged();await load(signal);},load);
  }
  const stale=draft&&draft.basis!==report?.sha256;
  const canReview=review&&report?.decisionStatus==='awaiting_verification'&&report.latest.recordedBy!==ctx.subject&&
    (report.latest.evidence.kind!=='job_document'||ctx.grants.includes('documents:read'));
  const selectedReceipt=receipts?.items.find(r=>r.id===draft?.receiptId);
  const responding=mode==='decline'||mode==='counteroffer',openOffer=report?.currentPresentation&&['pending','counteroffer_pending'].includes(report.decisionStatus);
  return <section aria-label="Customer signature evidence"><h5>Customer decisions</h5>
    <button type="button" className="button secondary" disabled={flow.locked} onClick={()=>flow.run(load)}>{report?'Refresh customer decisions':'Open customer decisions'}</button>
    {flow.busy&&<p role="status">Checking customer decisions…</p>}{flow.error&&<p role="alert">{flow.error}</p>}
    {report&&<>
      <p><strong>{decisionStatusNames[report.decisionStatus]}</strong></p>
      <section aria-label="Carrier determinations for this edition"><h6>Carrier determinations for this edition</h6>
        {report.carrierDeterminations?.length?<ul>{report.carrierDeterminations.map(d=><li key={d.id}>
          {determinationNames[d.decision]} · Approved {signedDollars(d.approvedCents)} of {signedDollars(d.requestedCents)} · {d.determinationDate} · {d.sourceReference}</li>)}</ul>:
          <p>No carrier determination is recorded for the supplement edition on this amendment.</p>}</section>
      {report.currentPresentation?<p>Latest presentation · receipt {report.currentPresentation.revision} · Intended signer {report.currentPresentation.intendedSigner}</p>:
        <p>Record how the customer received an edition to attach signature evidence.</p>}
      {write&&report.currentPresentation&&report.decisionStatus==='pending'&&!mode&&<button type="button" className="button secondary" disabled={flow.locked} onClick={()=>record()}>
        Record customer signature evidence</button>}
      {write&&openOffer&&!mode&&<><button type="button" disabled={flow.locked} className="button secondary" onClick={()=>record('decline')}>Record customer decline</button>{' '}
        <button type="button" disabled={flow.locked} className="button secondary" onClick={()=>record('counteroffer')}>Record customer counteroffer</button></>}
      {review&&report.decisionStatus==='counteroffer_pending'&&!mode&&<button type="button" disabled={flow.locked} className="button secondary"
        onClick={()=>{setMode('accept');setDraft({basis:report.sha256});}}>Accept counter terms for revision</button>}
      {canReview&&!mode&&<button type="button" disabled={flow.locked} className="button secondary" onClick={()=>{setMode('review');setDraft({basis:report.sha256});}}>Review signature evidence</button>}
      {(mode==='record'||responding)&&<form className="protected-form" onSubmit={e=>{e.preventDefault();save(responding?mode:'record_signature');}}><fieldset disabled={flow.locked||stale}>
        <legend>{responding?'Observed customer response':'Observed customer signature'}</legend>
        <label>Presented edition receipt<select aria-label="Presented edition receipt" required value={draft.receiptId} onChange={e=>setDraft({...draft,receiptId:e.target.value})}>
          <option value="">Select the original presentation receipt</option>{receipts?.items.filter(r=>samePresentedOffer(r,report.currentPresentation,report.activeFromPresentationRevision)).map(r=>
            <option key={r.id} value={r.id}>Receipt {r.revision} · {r.presentedDate} · {r.recipientName} · Edition {r.editionRevision}</option>)}</select></label>
        {(!receipts||receipts.nextBeforeRevision)&&<button type="button" className="text-button" onClick={()=>flow.run(s=>receiptPage(s,Boolean(receipts)))}>{receipts?'Load earlier signature receipts':'Load signature receipts'}</button>}
        {selectedReceipt&&<p>Intended signer {selectedReceipt.intendedSigner} · Presented file SHA-256 <code>{selectedReceipt.contentSha256}</code></p>}
        {responding?<><label>Respondent name<input required maxLength={200} value={draft.respondentName} onChange={e=>setDraft({...draft,respondentName:e.target.value})}/></label>
          <label>Customer response date<input required type="date" min={selectedReceipt?.presentedDate} value={draft.responseDate} onChange={e=>setDraft({...draft,responseDate:e.target.value})}/></label>
          <label>Customer response reference<input required maxLength={200} value={draft.sourceReference} onChange={e=>setDraft({...draft,sourceReference:e.target.value})}/></label>
          {mode==='counteroffer'&&<><label>Proposed terms<input required maxLength={1000} value={draft.counterTerms} onChange={e=>setDraft({...draft,counterTerms:e.target.value})}/></label>
            <label>Proposed net change<input inputMode="decimal" value={draft.proposedNet} onChange={e=>setDraft({...draft,proposedNet:e.target.value})}/></label></>}
          <button className="button primary">{mode==='decline'?'Save customer decline':'Save customer counteroffer'}</button></>:<>
        <label>Customer signature name<input required maxLength={200} value={draft.signerName} onChange={e=>setDraft({...draft,signerName:e.target.value})}/></label>
        <label>Customer signing date<input required type="date" min={selectedReceipt?.presentedDate} value={draft.signedDate} onChange={e=>setDraft({...draft,signedDate:e.target.value})}/></label>
        <SignatureEvidenceFields {...{api,ctx,job,draft,setDraft}} label="Signature evidence source"/>
        <button className="button primary">Save observed signature</button></>}
      </fieldset></form>}
      {mode==='review'&&<fieldset disabled={flow.locked||stale}><legend>Review the observed customer signature</legend>
        {report.latest&&<DecisionFacts event={report.latest} {...{api,ctx,job}}/>}
        <label>Signature review note<input required maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/></label>
        <button type="button" className="button primary" onClick={()=>save('verify_signature')}>Verify customer signature</button>{' '}
        <button type="button" className="button secondary" onClick={()=>save('return_signature')}>Return signature evidence</button></fieldset>}
      {mode==='accept'&&<fieldset disabled={flow.locked||stale}><legend>Accept counter terms to prepare a revised edition</legend>
        <p>{report.latest.counterTerms} · Proposed net change {report.latest.proposedNetCents===null?'Not stated':signedDollars(report.latest.proposedNetCents)}</p>
        <label>Counter terms acceptance note<input required maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/></label>
        <button type="button" className="button primary" onClick={()=>save('accept_counter_terms')}>Confirm counter terms for revision</button></fieldset>}
      {stale&&<p>This decision changed. Cancel the entry and review the latest evidence.</p>}
      {mode&&!flow.uncertain&&<button type="button" className="text-button" disabled={flow.busy} onClick={close}>Cancel {responding||mode==='accept'?'customer response':'signature entry'}</button>}
      {flow.uncertain&&<button type="button" className="button secondary" disabled={flow.busy} onClick={()=>save(lastAction)}>Retry exact decision entry</button>}
      {report.items.filter(e=>mode!=='review'||e.id!==report.latest?.id).map(e=><DecisionFacts key={e.id} event={e} {...{api,ctx,job}}/>)}
      {report.nextBeforeRevision&&<button type="button" className="text-button" disabled={flow.locked} onClick={()=>flow.run(s=>load(s,true))}>Load earlier customer decisions</button>}
    </>}
  </section>;
}
