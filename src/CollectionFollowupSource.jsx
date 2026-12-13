import React from 'react';
import {DisputeDetail} from './CollectionDisputes.jsx';
import {PromiseDetail} from './CollectionPromises.jsx';
import MortgageLenderChecklist from './MortgageLenderChecklist.jsx';
import MortgageInspections from './MortgageInspections.jsx';
import DepreciationDeadline from './DepreciationDeadline.jsx';
import DepreciationDeficiencies from './DepreciationDeficiencies.jsx';
import {validDispute,validCollectionHistory,verifyCollectionEvidenceHistory} from './lib/collection-disputes.mjs';
import {validResolutionDetail} from './lib/collection-dispute-resolution.mjs';
import {validPromiseDetail} from './lib/collection-promises.mjs';
import {validMortgageReport} from './lib/mortgage-case.mjs';
import {validHeldCheck} from './lib/held-checks.mjs';
import {validDepreciationReport} from './lib/depreciation-file.mjs';
import {authenticRecoverabilityHistory} from './lib/depreciation-recoverability.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {same} from './lib/collection-applications.mjs';
import {queueActions,queueSourcePath} from './lib/collection-followup-queue.mjs';

export function activeQueuePin(row,body){
  switch(row.actionKind){
    case 'dispute_followup':return body.dispute.status==='open'?body.dispute.followups?.current?.event:null;
    case 'promise_due':return body.promise.status==='active'?body.promise.current.event:null;
    case 'mortgage_document':{
      const item=body.documentChecklist?.items.find(i=>i.itemId===row.actionId);
      return item?.status==='outstanding'?item.request:item?.status==='needs_correction'?item.issues?.find(i=>i.status==='open')?.notice:null;
    }
    case 'mortgage_inspection':{
      const i=body.inspections?.items.find(i=>i.inspectionId===row.actionId);return i?.status==='scheduled'?i.appointment:null;
    }
    case 'depreciation_deadline':return body.filings?.current?null:body.filingDeadline?.current?.event;
    case 'depreciation_deficiency':return body.deficiencies?.items.find(x=>x.deficiencyId===row.actionId&&x.status==='open')?.event;
    default:return null;
  }
}
export async function fetchFollowupSource(api,ctx,row,branchId,signal){
  const path=queueSourcePath(row);if(!path||path!==row.apiPath||!ctx.branchIds.some(b=>b.toLowerCase()===branchId))throw Error('Choose a collection source from your current branch.');
  const [job,claim,body,held]=await Promise.all([api.request('/v1/operating-records/jobs/'+row.jobId,{signal}),
    row.claimId?api.request('/v1/claims/'+row.claimId,{signal}):null,api.request(path,{signal}),
    row.kind==='mortgage_case'?api.request(path.slice(0,-'/mortgage-case'.length),{signal}):null]);
  if(job?.id!==row.jobId||job.branchId!==branchId||row.claimId&&(claim?.id!==row.claimId||claim.jobId!==job.id||claim.branchId!==branchId))
    throw Error('The selected source could not be verified for this job and branch.');
  let valid=false;
  if(row.kind==='dispute')valid=body?.dispute?.disputeId===row.recordId&&validDispute(body.dispute,job)&&validResolutionDetail(body)&&validCollectionHistory(body.events,body.dispute,'disputeId',job)&&await verifyCollectionEvidenceHistory(body.events);
  if(row.kind==='promise')valid=validPromiseDetail(body,job,row.recordId)&&await verifyCollectionEvidenceHistory(body.events);
  if(row.kind==='mortgage_case')valid=held?.latest?.checkId===row.recordId&&validHeldCheck(held.latest,claim)&&body.caseId===row.recordId&&validMortgageReport(body,claim,held.latest);
  if(row.kind==='depreciation')valid=body.file?.fileId===row.recordId&&validDepreciationReport(body,claim)&&await authenticRecoverabilityHistory(body.file.recoverabilityReviews);
  if(!valid)throw Error('The collection source, its job and its retained evidence could not be verified.');
  return {row,job,claim,path,body,current:same(activeQueuePin(row,body),row.source)};
}
export default function CollectionFollowupSource({api,ctx,onFailure,source,reload,onBack,onJob}){
  const {row,job,claim,path,body:report}=source,shared={api,ctx,path,claim,report,reload,onFailure};
  const inspection=row.actionKind==='mortgage_inspection'?report.inspections.items.find(i=>i.inspectionId===row.actionId):null;
  const draw=inspection?report.draws.items.find(d=>d.drawId===inspection.drawId):null;
  return <section aria-label="Collection follow-up source"><div className="section-head"><h2>{row.title}</h2><button type="button" className="button secondary" onClick={onBack}>Back to collection follow-ups</button></div>
    <p>{job.number} · {job.name} · {queueActions[row.actionKind]} · Queued for {row.dueDate}</p>
    {claim&&<p>{claim.data.carrier} · Claim {claim.data.claimReference}</p>}
    {!source.current&&<p role="status">The action has changed since this queue was loaded. The source below shows its current state.</p>}
    {row.kind==='dispute'&&<DisputeDetail key={report.dispute.sha256} {...{api,ctx,job,onFailure}} path={path.slice(0,path.lastIndexOf('/'))} detail={report} refresh={reload}/>}
    {row.kind==='promise'&&<section className="card padded" aria-label="Installment balance"><h3>Installment balance</h3>
      <p>{report.promise.invoice.invoiceReference} · {report.promise.payer.payerName} · Due {report.promise.current.expectedDate}</p>
      <p>Agreed {signedDollars(report.promise.current.promisedCents)} · Applied to installment {signedDollars(report.fulfillment.matchedCents)} · Still due {signedDollars(report.fulfillment.remainingCents)}</p></section>}
    {row.kind==='promise'&&<PromiseDetail key={report.promise.sha256} {...{api,ctx,job,onFailure}} path={path.slice(0,path.lastIndexOf('/'))} detail={report} refresh={reload}/>}
    {row.actionKind==='mortgage_document'&&<MortgageLenderChecklist key={report.sha256} {...shared} focusItemId={row.actionId}/>}
    {inspection&&draw&&<MortgageInspections key={report.sha256} {...shared} draw={draw} focusInspectionId={row.actionId}/>}
    {row.actionKind==='depreciation_deadline'&&<DepreciationDeadline key={report.sha256} {...shared}/>}
    {row.actionKind==='depreciation_deficiency'&&<DepreciationDeficiencies key={report.sha256} {...shared} focusDeficiencyId={row.actionId}/>}
    <details><summary>Queued source revision</summary><p>Revision {row.source.revision} · <code>{row.source.sha256}</code></p></details>
    <button className="text-button" type="button" onClick={()=>onJob(job)}>Open full job {job.number}</button>
  </section>;
}
