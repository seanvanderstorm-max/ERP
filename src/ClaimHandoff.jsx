import React,{useEffect,useRef,useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {scopeLineLabel} from './lib/claim-roof-location.mjs';
import {evidenceNames,verifyHandoff,verifyHandoffDownload} from './lib/claim-handoff.mjs';
import {StatementSource} from './CarrierStatementFields.jsx';
import {checkKinds,checkStates} from './lib/held-checks.mjs';
import SupplementHandoffWorkflow from './SupplementHandoffWorkflow.jsx';
import {ReconciliationAmounts} from './AmendmentAuthorityReconciliation.jsx';
import {ChecklistSummary} from './MortgageLenderChecklist.jsx';
import {lenderChannels} from './lib/mortgage-lender-packets.mjs';
import {CustodySummary} from './MortgageCustody.jsx';
import {DrawAmounts} from './MortgageDraws.jsx';
import {InspectionSlot} from './MortgageInspections.jsx';
import {inspectionOutcomeNames,inspectionStatusNames} from './lib/mortgage-inspection-outcomes.mjs';
import {InstrumentAmounts} from './MortgageInstrumentStatus.jsx';
import {DepreciationOpening} from './DepreciationFile.jsx';
import {RecoverabilityHistory} from './DepreciationRecoverability.jsx';
import {DeadlineSummary} from './DepreciationDeadline.jsx';
import {CompletionSource,CompletionSummary} from './DepreciationCompletion.jsx';
import {PacketFacts} from './DepreciationPackets.jsx';
import {PacketReviewHistory} from './DepreciationPacketReview.jsx';
import {FilingFacts} from './DepreciationFilings.jsx';
import {DeficiencyFacts} from './DepreciationDeficiencies.jsx';
import {ReplyHistory} from './DepreciationReplies.jsx';
import {CarrierDecisionFacts,FilingBalance} from './DepreciationDecisions.jsx';
import {ReceiptMatchFacts} from './DepreciationReceiptMatches.jsx';

function ScopeSource({label,source,subtotal}){
  return <p><strong>{label}</strong> · {source?<>{source.sourceReference} · revision {source.revision} · {signedDollars(subtotal)}</>:'Not entered'}</p>;
}
function Summary({report:r}){
  const c=r.comparison,w=r.worksheet,s=r.supplements,h=r.heldChecks;
  const missing=r.missingEvidence.filter(k=>k!=='supplements'&&k!=='held_checks');
  return <>
    <h4>{r.claim.carrier} · {r.claim.claimReference}</h4><p>{r.job.number} · {r.job.name} · Loss date {r.claim.lossDate}</p>
    {missing.length>0&&<p><strong>Evidence not entered</strong> · {missing.map(k=>evidenceNames[k]).join(', ')}</p>}
    <h4>Scope and variance review</h4>
    <ScopeSource label="Carrier estimate" source={c.carrier} subtotal={c.carrierSubtotalCents}/>
    <ScopeSource label="Contractor scope" source={c.contractor} subtotal={c.contractorSubtotalCents}/>
    {c.differenceCents!==null&&<p>Contractor scope less carrier estimate <strong>{signedDollars(c.differenceCents)}</strong></p>}
    <p>Worksheet · {w.status==='missing'?'Not entered':w.status+' · revision '+w.latest.revision}</p>
    {w.status==='superseded'&&<p>Review the worksheet against the current source revisions.</p>}
    <h4>Carrier settlement statement</h4>
    {r.carrierStatement?<StatementSource event={r.carrierStatement}/>:<p>No settlement statement entered.</p>}
    {r.depreciationFile&&<section aria-label="Depreciation file in handoff"><h4>Depreciation collection file</h4>
      <DepreciationOpening file={r.depreciationFile.file}/><DeadlineSummary state={r.depreciationFile.file.filingDeadline}/>
      {r.depreciationFile.file.completionChecklist&&<><CompletionSummary state={r.depreciationFile.file.completionChecklist}/>
        {r.depreciationFile.file.completionChecklist.items.map(item=><div key={item.itemId}><h5>{item.itemName}</h5><CompletionSource item={item}/></div>)}</>}
      {r.depreciationFile.file.requestPackets?.latest&&<PacketFacts packet={r.depreciationFile.file.requestPackets.latest}/>}
      <PacketReviewHistory history={r.depreciationFile.file.packetReviews}/>
      {r.depreciationFile.file.filings?.items.map(f=><div key={f.filingId}><h5>Filing receipt</h5><FilingFacts filing={f}/></div>)}
      {r.depreciationFile.file.deficiencies?.items.map(d=><div key={d.deficiencyId}><h5>{d.itemName}</h5><DeficiencyFacts row={d} filing={r.depreciationFile.file.filings.items.find(f=>f.filingId===d.filingId)}/><ReplyHistory row={d}/></div>)}
      {r.depreciationFile.file.carrierDecisions?.current&&<><h5>Current filing decision balance</h5><FilingBalance row={r.depreciationFile.file.carrierDecisions.current}/></>}
      {r.depreciationFile.file.carrierDecisions?.items.map(d=><CarrierDecisionFacts key={d.decisionId} row={d}/>)}
      {r.depreciationFile.file.receiptMatches?.items.map(m=><div key={m.matchId}><h5>Receipt match</h5><ReceiptMatchFacts match={m}/></div>)}
      <RecoverabilityHistory state={r.depreciationFile.file.recoverabilityReviews} filings={r.depreciationFile.file.filings}/>
      <p>Statement SHA-256 <code>{r.depreciationFile.file.statement.sha256}</code></p></section>}
    <h4>Supplements and linked lines</h4>
    {s.count?<><p>{s.count} recorded · Requested {signedDollars(s.requestedCents)} · Active linked amount {signedDollars(s.activeLinkedCents)}</p>
      {s.items.map(item=><details key={item.id}><summary>{item.title} · {item.status} · {signedDollars(item.requestedCents)}</summary>
        <p>Revision {item.revision} · Active linked amount {signedDollars(item.activeLinkedCents)}</p>
        {item.activeLines.length?<ul>{item.activeLines.map(l=><li key={l.code}>{scopeLineLabel(l)} · {signedDollars(l.amountCents)} · Worksheet revision {l.worksheetRevision}</li>)}</ul>:
          <p>No active linked lines.</p>}<SupplementHandoffWorkflow workflow={item.workflow}/></details>)}</>:<p>No supplements entered.</p>}
    <h4>Held checks and reported releases</h4>
    {h.count?<><p>{h.count} recorded · Original {signedDollars(h.faceCents)} · Reported released {signedDollars(h.releasedCents)} · Remaining held {signedDollars(h.remainingCents)}</p>
      {h.instrumentStatuses&&<InstrumentAmounts status={h}/>}
      {h.items.map(check=><details key={check.checkId}><summary>{check.checkReference} · {checkStates[check.status]} · {signedDollars(check.remainingCents)} remaining</summary>
        <p>{checkKinds[check.kind]} · {check.holder} · {check.checkDate} · {check.checkSourceReference}</p>
        <p>Original {signedDollars(check.faceCents)} · Released {signedDollars(check.releasedCents)}</p>
        {h.instrumentStatuses?.[check.checkId]&&<><p>Instrument · {h.instrumentStatuses[check.checkId].status}</p><InstrumentAmounts status={h.instrumentStatuses[check.checkId]}/></>}
        {r.heldCheckReturns?.filter(e=>e.checkId===check.checkId).map(e=><p key={e.id}>{e.action==='record_return'?'Returned check face '+signedDollars(e.data.check.faceCents)+' · '+e.data.returnDate+' · '+e.data.returnedBy:'Bank return corrected'}
          {' · '}{e.data.reason} · {e.data.sourceReference} · {e.actor}</p>)}
        {check.release&&<p>Latest release {check.release.releaseReference} · {check.release.releaseDate} · {signedDollars(check.release.amountCents)}
          {check.release.learnedDate?' · Learned '+check.release.learnedDate:''}</p>}</details>)}</>:
      <p>No held checks entered.</p>}
    <p>Check releases describe custody. Cash receipts and bank deposits have their own records.</p>
    {r.mortgageCases?.length>0&&<section aria-label="Mortgage cases in handoff"><h4>Mortgage collection cases</h4>
      {r.mortgageCases.map(({case:c,currentCheck,instrumentStatus})=><details key={c.caseId}><summary>{c.heldCheck.checkReference} · {c.payerName}</summary>
        <p>Payer source {c.payerSourceReference} · Held at opening {signedDollars(c.heldCheck.remainingCents)} · Currently held {signedDollars(currentCheck.remainingCents)}</p>
        {instrumentStatus&&<><InstrumentAmounts status={instrumentStatus}/>
          {instrumentStatus.stop&&<p>Stopped {instrumentStatus.stop.stopDate} · {instrumentStatus.stop.reason} · {instrumentStatus.stop.evidence.reference??instrumentStatus.stop.evidence.versionId}</p>}
          {instrumentStatus.replacement&&<p>Replacement {instrumentStatus.replacement.instrument.checkReference} · {instrumentStatus.replacement.sourceReference}</p>}</>}
        {c.custody&&<><CustodySummary custody={c.custody}/><ul>{c.custody.items.map(h=><li key={h.handoffId}>{h.status} · {h.releasedBy} to {h.receivedBy} ·
          {' '}{h.transferredAt} · {h.sourceReference}{h.voided?' · '+h.voided.reason:''}</li>)}</ul></>}
        <p>Outstanding endorsements · {c.endorsements?.outstandingCount??0}</p>
        {c.draws?.items.map(d=><div key={d.drawId}><h5>{d.drawReference}</h5><p>{d.lenderName} · {d.sourceReference}</p>
          <p style={{whiteSpace:'pre-wrap'}}>{d.conditions}</p><DrawAmounts row={d}/>
          {c.drawMatches?.items.filter(m=>m.drawId===d.drawId).map(m=><p key={m.matchId}>{m.release.releaseReference} · {m.kind} · {m.status} · {signedDollars(m.amountCents)} · {m.sourceReference}</p>)}
          {c.inspections?.items.filter(i=>i.drawId===d.drawId).map(i=><div key={i.inspectionId}><strong>{i.inspectionReference} · {inspectionStatusNames[i.status]}</strong><InspectionSlot slot={i}/>
            {i.appointments.flatMap(s=>(s.outcomeHistory??[]).map(o=><p key={o.outcomeId}>Appointment revision {s.event.revision} · {inspectionOutcomeNames[o.outcome]} ·
              {' '}{o.outcomeDate} · {o.reportedBy} · {o.status} · {o.findings}</p>))}</div>)}</div>)}
        {c.endorsements?.items.map(item=><div key={item.payeeId}><p>{item.payeeName}{item.payeeReference?' · '+item.payeeReference:''}
          {' · '}{item.status} · {item.instructionSource}</p>
          {item.endorsement&&<p>Signed by {item.endorsement.signerName} · {item.endorsement.endorsementDate} ·
            {' '}{item.endorsement.evidence.reference??item.endorsement.evidence.versionId}</p>}
          {item.lastRetraction&&<p>Retracted endorsement · {item.lastRetraction.reason} · {item.lastRetraction.sourceReference}</p>}
        </div>)}
        {c.documentChecklist&&<><h5>Lender document checklist</h5><ChecklistSummary state={c.documentChecklist}/>
          {c.documentChecklist.items.map(r=><div key={r.itemId}><p>{r.documentName} · {r.ownerName} · {r.status==='completed'?'Completed':r.status==='needs_correction'?'Needs correction':r.overdue?'Overdue':'Outstanding'} ·
            {' '}{r.dueDate?'Due '+r.dueDate:'Due date not stated'} · {r.sourceReference}</p>
            {r.issues?.map(i=><p key={i.issueId}>{i.kind} · {i.reportedDate} · {i.sourceReference} · {i.correction?'Corrected '+i.correction.correctedDate+' · '+i.correction.reason:'Correction outstanding'}</p>)}</div>)}</>}
        {c.packets&&<><h5>Lender packet deliveries</h5>{c.packets.items.map(p=><details key={p.packetId}><summary>{p.deliveryReference} · {p.status}</summary>
          <p>{p.recipientName} · {p.deliveredDate} · {lenderChannels[p.channel]}</p>
          <ul>{p.documents.map(d=><li key={d.itemId}>{d.documentName} · {d.evidence.reference??d.evidence.versionId} · <code>{d.completion.sha256}</code></li>)}</ul>
          {p.voided&&<p>Void reason {p.voided.reason} · {p.voided.sourceReference}</p>}</details>)}</>}
      </details>)}
    </section>}
  </>;
}
function Panel({api,ctx,claim,onFailure}){
  const [preview,setPreview]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[stale,setStale]=useState(false),[done,setDone]=useState(false);
  const active=useRef(null),urls=useRef(new Set());
  useEffect(()=>()=>{active.current?.abort();active.current=null;for(const url of urls.current)URL.revokeObjectURL(url);urls.current.clear();},[api]);
  const path='/v1/claims/'+encodeURIComponent(claim.id)+'/handoff',canExport=ctx.grants.includes('claim-collections:export');
  async function run(download=false){
    if(active.current)return;
    const ctrl=new AbortController(),signal=ctrl.signal;active.current=ctrl;
    setBusy(true);setError('');setDone(false);
    try{
      if(!download){
        setPreview(null);
        const result=await api.request(path,{signal});await verifyHandoff(result,claim);
        if(!signal.aborted){setPreview(result);setStale(false);}
        return;
      }
      const session=await api.request('/auth/session',{signal});
      if(!sameReviewScope(ctx,session?.context)||!session.csrfToken)throw Object.assign(Error('Your claim access changed. Reopen the workspace.'),{status:403});
      const response=await api.request(path+'/export',{method:'POST',signal,rawResponse:true,timeoutMs:180000,
        headers:{'content-type':'application/json','x-csrf-token':session.csrfToken},body:JSON.stringify({expectedSha256:preview.snapshotSha256})});
      const file=await verifyHandoffDownload(response,preview,claim);
      if(signal.aborted)return;
      if(!sameReviewScope(ctx,await api.session({signal})))throw Object.assign(Error('Your claim access changed. Reopen the workspace.'),{status:403});
      if(signal.aborted)return;
      const url=URL.createObjectURL(file.blob),link=document.createElement('a');urls.current.add(url);
      try{link.href=url;link.download='roofus-claim-handoff-'+file.id+'.json';document.body.appendChild(link);link.click();setDone(true);}
      finally{link.remove();setTimeout(()=>{if(urls.current.delete(url))URL.revokeObjectURL(url);},1000);}
    }catch(e){
      if(signal.aborted)return;
      if(download&&e.status===409){setStale(true);setError('The claim changed since this preview. Refresh the handoff before downloading.');}
      else setError(e.message||'The claim handoff could not be loaded.');
      if(e.status===401||e.status===403){setPreview(null);onFailure?.(e);}
    }finally{if(active.current===ctrl){active.current=null;setBusy(false);}}
  }
  return <section className="card padded" aria-label="Current claim handoff"><h3>Current claim handoff</h3>
    {ctx.grants.includes('contracts:read')&&<p><a href={'#amendment-reconciliation-'+claim.id}>Review amendment authority</a></p>}
    <div className="row-actions"><button className="button secondary" disabled={busy} onClick={()=>run()}>{preview?'Refresh claim handoff':'Open claim handoff'}</button>
      {preview&&canExport&&<button className="button secondary" disabled={busy||stale} onClick={()=>run(true)}>Download reviewed handoff</button>}</div>
    {busy&&<p role="status">Verifying claim handoff…</p>}{error&&<p role="alert">{error}</p>}{done&&<p role="status">Verified handoff downloaded.</p>}
    {preview&&<><p>Preview captured {new Date(preview.capturedAt).toLocaleString()}</p><Summary report={preview.report}/>
      {preview.report.authorityReconciliation&&<section aria-label="Reviewed amendment authority handoff"><h4>Reviewed amendment authority handoff</h4>
        <ReconciliationAmounts report={preview.report.authorityReconciliation}/></section>}</>}
  </section>;
}
export default function ClaimHandoff({api,ctx,claim,onFailure}){
  if(!['jobs:read','claims:read','supplements:read','claim-collections:read'].every(g=>ctx.grants.includes(g)))return null;
  const key=JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants,claim.id]);
  return <Panel key={key} {...{api,ctx,claim,onFailure}}/>;
}
