import React,{useEffect,useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {DisputeDetail} from './CollectionDisputes.jsx';
import {PromiseDetail} from './CollectionPromises.jsx';
import MortgageCollectionCase from './MortgageCollectionCase.jsx';
import HeldCheckReturns from './HeldCheckReturns.jsx';
import DepreciationFile from './DepreciationFile.jsx';
import {validDispute,validCollectionHistory,verifyCollectionEvidenceHistory} from './lib/collection-disputes.mjs';
import {validResolutionDetail} from './lib/collection-dispute-resolution.mjs';
import {validPromiseDetail} from './lib/collection-promises.mjs';
import {validDepreciationReport,validDepreciationEvent} from './lib/depreciation-file.mjs';
import {validHeldCheck} from './lib/held-checks.mjs';
import {eventPin,same} from './lib/collection-applications.mjs';
import {signedDollars} from './lib/progress-retainage.mjs';
import {datedCasePath} from './lib/dated-collections-handoff.mjs';
import {authenticRecoverabilityHistory} from './lib/depreciation-recoverability.mjs';

export default function DatedCollectionSource({api,ctx,job,row,onFailure}){
  const path=datedCasePath(row,job),action=useAmendmentAction({api,ctx,path,onFailure}),[current,setCurrent]=useState(null);
  async function load(signal){
    const [data,claim]=await Promise.all([api.request(path,{signal}),row.claimId?api.request('/v1/claims/'+row.claimId,{signal}):null]);
    if(row.claimId&&(claim?.id!==row.claimId||claim.jobId!==job.id||claim.branchId!==job.branchId))throw Error('This source does not belong to the reviewed job.');
    let verified=false;
    if(row.kind==='dispute'||row.kind==='promise'){
      verified=row.kind==='dispute'?data?.dispute?.disputeId===row.recordId&&validDispute(data.dispute,job)&&validResolutionDetail(data)&&validCollectionHistory(data.events,data.dispute,'disputeId',job):
        validPromiseDetail(data,job,row.recordId);
      verified=verified&&data.events.some(e=>same(eventPin(e),row.source))&&await verifyCollectionEvidenceHistory(data.events);
    }else{
      const held=row.kind==='held_check';
      verified=held?data.latest?.checkId===row.recordId&&validHeldCheck(data.latest,claim):
        data.file?.fileId===row.recordId&&validDepreciationReport(data,claim)&&await authenticRecoverabilityHistory(data.file.recoverabilityReviews);
      if(verified){
        const historical=await api.request(path+'/history?beforeRevision='+(row.source.revision+1),{signal}),e=historical?.items?.[0];
        verified=(held?validHeldCheck(e,claim)&&e.checkId===row.recordId:validDepreciationEvent(e,claim)&&e.fileId===row.recordId)&&same(eventPin(e),row.source);
      }
    }
    if(!verified)throw Error('The current collection record could not be tied to the revision in this handoff.');
    if(!signal.aborted)setCurrent({data,claim});
  }
  useEffect(()=>{action.run(load);},[path,row.source.sha256]);
  const d=current?.data,base=path.slice(0,path.lastIndexOf('/'));
  return <section aria-label="Current collection source"><h5>Current collection source</h5>
    {action.busy&&<p role="status">Opening the source record…</p>}{action.error&&<p role="alert">{action.error}</p>}
    {d&&row.kind==='promise'&&<PromiseDetail {...{api,ctx,job,onFailure}} path={base} detail={d} refresh={load}/>}
    {d&&row.kind==='dispute'&&<DisputeDetail {...{api,ctx,job,onFailure}} path={base} detail={d} refresh={load}/>}
    {d&&row.kind==='held_check'&&<><p>{d.latest.checkReference} · Holder {d.latest.holder} · Currently held {signedDollars(d.latest.remainingCents)}</p>
      <HeldCheckReturns {...{api,ctx,job,onFailure}} check={d.latest} claim={current.claim} onChange={load}/>
      <MortgageCollectionCase {...{api,ctx,job,onFailure}} check={d.latest} claim={current.claim} initialOpen/></>}
    {d&&row.kind==='depreciation'&&<DepreciationFile {...{api,ctx,onFailure}} claim={current.claim} initialReport={d}/>}
  </section>;
}
