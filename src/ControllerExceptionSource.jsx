import React from 'react';
import {exceptionAmounts,exceptionSourcePath} from './lib/collection-controller-exceptions.mjs';
import {same,eventPin} from './lib/collection-applications.mjs';
import {verifyCollectionEvidenceHistory} from './lib/collection-disputes.mjs';
import {validReturnRegister} from './lib/held-check-returns.mjs';
import {validHeldCheck} from './lib/held-checks.mjs';
import {validMortgageReport} from './lib/mortgage-case.mjs';
import {validDepreciationReport} from './lib/depreciation-file.mjs';
import {authenticRecoverabilityHistory} from './lib/depreciation-recoverability.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import HeldCheckReturns from './HeldCheckReturns.jsx';
import MortgageCollectionCase from './MortgageCollectionCase.jsx';
import MortgageDraws from './MortgageDraws.jsx';
import MortgageInstrumentStatus from './MortgageInstrumentStatus.jsx';
import DepreciationReceiptMatches from './DepreciationReceiptMatches.jsx';

export async function fetchControllerException(api,ctx,row,branchId,signal){
  if(row.apiPath!==exceptionSourcePath(row)||!ctx.branchIds.some(k=>k.toLowerCase()===branchId))throw Error('Choose an exception from the current branch.');
  const isCarrier=row.kind==='unmatched_carrier_approval',isReturn=row.kind==='returned_check',isRelease=row.kind==='unmatched_draw_release';
  const heldPath='/v1/claims/'+row.claimId+'/held-checks/'+row.recordId,path=row.apiPath,read=p=>api.request(p,{signal});
  const [job,claim,report,held,old]=await Promise.all([read('/v1/operating-records/jobs/'+row.jobId),read('/v1/claims/'+row.claimId),
    read(isReturn?heldPath+'/returns':path),isCarrier?null:read(heldPath),isRelease?read(heldPath+'/history?beforeRevision='+(row.source.revision+1)):null]);
  if(job?.id!==row.jobId||job.branchId!==branchId||claim?.id!==row.claimId||claim.jobId!==job.id||claim.branchId!==branchId)throw Error('The exception source belongs to a different job or branch.');
  const check=held?.latest;
  if(!isCarrier&&(held.claimId!==claim.id||check?.checkId!==row.recordId||!validHeldCheck(check,claim)))throw Error('The original held check could not be verified.');
  let source,amount,release;
  if(isReturn){
    if(!validReturnRegister(report,claim,check)||!await verifyCollectionEvidenceHistory(report.events))throw Error('The bank return record could not be verified.');
    source=report.active?.event;amount=report.active?.check.faceCents;
  }else if(isCarrier){
    if(report.file?.fileId!==row.recordId||!validDepreciationReport(report,claim)||!await authenticRecoverabilityHistory(report.file.recoverabilityReviews))throw Error('The carrier determination could not be verified.');
    const balance=report.receiptMatches.byDecision.find(b=>b.decisionId===row.actionId);
    source=balance?.decision;amount=balance?.remainingCents;
  }else{
    if(!validMortgageReport(report,claim,check))throw Error('The original mortgage case could not be verified.');
    if(isRelease){
      const event=old?.items?.[0];
      if(!validHeldCheck(event,claim)||event.checkId!==row.recordId||event.action!=='release'||!same(eventPin(event),row.source))throw Error('The selected historical release could not be verified.');
      const matched=report.drawMatches.items.filter(m=>m.status==='recorded'&&m.release.id===event.id).reduce((sum,m)=>sum+BigInt(m.amountCents),0n);
      const released=BigInt(event.release.amountCents);if(matched>released)throw Error('Refresh the release to verify its remaining allocation.');
      source=eventPin(event);amount=String(released-matched);release={...event.release,matchedCents:String(matched)};
    }else{source=report.instrumentStatus.stop?.event;amount=report.instrumentStatus.disputedCents;}
  }
  return {row,job,claim,path,report,check,release,current:same(source??null,row.source)&&amount===row.amountCents};
}
export default function ControllerExceptionSource({api,ctx,onFailure,source,reload,onJob,onBack}){
  const {row,job,claim,path,report,check,release}=source,shared={api,ctx,claim,path,report,reload,onFailure};
  return <section className="card padded" aria-label="Controller exception source"><div className="section-head"><h2>{row.title}</h2>
    <button className="button secondary" type="button" onClick={onBack}>Back to controller exceptions</button></div>
    <p>{job.number} · {job.name} · Claim {claim.data.claimReference}</p>
    <p>At queue selection · {exceptionAmounts[row.kind]} {signedDollars(row.amountCents)} · {row.sourceDate}</p>
    {!source.current&&<p role="status">This exception changed after the queue was loaded. Its current source is shown below.</p>}
    {row.kind==='returned_check'&&<HeldCheckReturns {...{api,ctx,claim,job,check,onFailure}} initial={report} onChange={reload}/>}
    {row.kind==='stopped_check'&&<MortgageInstrumentStatus key={report.sha256} {...shared}/>}
    {release&&<><h3>{release.releaseReference}</h3><p>Release {signedDollars(release.amountCents)} · {release.releaseDate} · {release.sourceReference}</p>
      <p>Matched to draws {signedDollars(release.matchedCents)} · Unmatched release {signedDollars(String(BigInt(release.amountCents)-BigInt(release.matchedCents)))}</p>
      {report.case?<MortgageDraws key={report.sha256} {...shared}/>:<MortgageCollectionCase {...{api,ctx,job,claim,check,onFailure}} initialOpen onCaseOpened={reload}/>}</>}
    {row.kind==='unmatched_carrier_approval'&&<DepreciationReceiptMatches key={report.sha256} {...shared} focusDecisionId={row.actionId}/>}
    <details><summary>Queued exception source</summary><p>Revision {row.source.revision} · <code>{row.source.sha256}</code></p></details>
    <button type="button" className="text-button" onClick={()=>onJob(job)}>Open full job {job.number}</button>
  </section>;
}
