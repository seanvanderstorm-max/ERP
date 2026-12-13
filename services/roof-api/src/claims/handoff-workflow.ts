import type {PoolClient} from 'pg';
import {ApiError} from '../domain/errors.js';
import {packageEditionManifest} from '../supplements/package-editions.js';
import {packageCoverage,retainedPackageSource} from '../supplements/package-preview.js';
import {packageReviewManifest} from '../supplements/package-reviews.js';
import {packageSubmissionManifest} from '../supplements/package-submissions.js';
import {correspondenceManifest} from '../supplements/submission-correspondence.js';
import {determinationManifest} from '../supplements/submission-determinations.js';
import {allocationManifest} from '../supplements/determination-allocations.js';
import {lifecycleManifest} from '../supplements/submission-lifecycle.js';

type V=Record<string,any>;
type Receipt={event:V};
function group(receipts:Receipt[],key:(e:V)=>string){
  const groups=new Map<string,Receipt[]>();
  for(const receipt of receipts){
    const id=key(receipt.event),items=groups.get(id);
    if(items)items.push(receipt);else groups.set(id,[receipt]);
  }
  return groups;
}
function submissionEntry(s:V,requestedCents:string,statusEvents:Receipt[],messages:Receipt[],decisions:Receipt[],allocations:Map<string,Receipt[]>){
  const lifecycle=statusEvents.map(({event:e})=>({id:e.id,revision:e.revision,sha256:e.sha256,action:e.action,status:e.status,
    observedDate:e.observedDate,sourceReference:e.sourceReference,reason:e.reason}));
  const status=lifecycle.at(-1)?.status??'active';
  const correspondence=messages.map(({event:e})=>({id:e.id,revision:e.revision,sha256:e.sha256,kind:e.kind,observedDate:e.observedDate,
    dueDate:e.dueDate,sourceReference:e.sourceReference,note:e.note,requestId:e.requestId}));
  const answered=new Set(correspondence.filter(e=>e.kind==='reply').map(e=>e.requestId));
  const openRequests=correspondence.filter(e=>e.kind==='information_request'&&!answered.has(e.id)).map(({id,revision,sha256,observedDate,dueDate,sourceReference,note})=>
    ({id,revision,sha256,observedDate,dueDate,sourceReference,note})).sort((a,b)=>{
      if(a.dueDate!==b.dueDate)return a.dueDate===null?1:b.dueDate===null?-1:a.dueDate<b.dueDate?-1:1;
      return a.id<b.id?-1:a.id>b.id?1:0;
    });
  const determinations=decisions.map(({event:e})=>({id:e.id,revision:e.revision,sha256:e.sha256,decision:e.decision,approvedCents:e.approvedCents,
    determinationDate:e.determinationDate,sourceReference:e.sourceReference,...(allocations.has(e.id)?{lineAllocationHistory:allocations.get(e.id)!.map(({event})=>event)}:{})}));
  const latestDetermination=determinations.at(-1)??null;
  const nextAction=status==='withdrawn'?'on_hold_withdrawn':openRequests.length?'reply_to_carrier':latestDetermination?'review_determination':'await_carrier_response';
  return {id:s.id,revision:s.revision,sha256:s.sha256,editionId:s.editionId,editionRevision:s.editionRevision,editionSha256:s.editionSha256,
    reviewId:s.reviewId,reviewSha256:s.reviewSha256,submittedDate:s.submittedDate,timeZone:s.timeZone,channel:s.channel,recipient:s.recipient,
    submissionReference:s.submissionReference,sourceReference:s.sourceReference,requestedCents,status,lifecycle,correspondence,openRequests,
    determinations,latestDetermination,approvedCents:latestDetermination?.approvedCents??null,nextAction};
}

/** Build optional workflow sections for the one authorized claim in the caller's existing handoff snapshot. */
export async function handoffWorkflows(c:PoolClient,claim:V,claimVersion:V,job:V,records:Map<string,V>,versions:Map<string,V>,
  journal:{worksheetLinks:Receipt[];worksheetReversals:Receipt[]}){
  const result=new Map<string,V>();
  if(!records.size)return result;
  const branches=[claim.branchId],id=claim.id;
  const saved=await packageEditionManifest(c,branches,journal.worksheetLinks,journal.worksheetReversals,id);
  if(!saved.length)return result;
  const reviewed=await packageReviewManifest(c,branches,saved,id);
  const submitted=await packageSubmissionManifest(c,branches,reviewed,id);
  const messages=await correspondenceManifest(c,branches,submitted,id);
  const decisions=await determinationManifest(c,branches,submitted,id);
  const allocations=group(await allocationManifest(c,decisions,saved),e=>e.determinationId);
  const statuses=await lifecycleManifest(c,branches,submitted,id);
  const bySubmission=(e:V)=>e.submissionId;
  const threads=group(messages,bySubmission),determinations=group(decisions,bySubmission),lifecycle=group(statuses,bySubmission);
  const reviewByEdition=new Map(reviewed.map(({event})=>[event.editionId,event]));
  const submittedBySupplement=group(submitted,e=>e.supplementId);
  const links=group(journal.worksheetLinks,e=>e.supplement.id),corrections=group(journal.worksheetReversals,e=>e.supplement.id);
  for(const [supplementId,editionsForSupplement] of group(saved,e=>e.supplementId)){
    const record=records.get(supplementId),version=versions.get(supplementId);
    if(!record||!version)throw new ApiError('HANDOFF_INTEGRITY',503,'The package supplement is outside this claim.');
    const coverage=packageCoverage(record,links.get(supplementId)??[],corrections.get(supplementId)??[]);
    const {sourceSha256:currentSourceSha256}=await retainedPackageSource(c,record,version,claim,claimVersion,job,coverage);
    const editions=editionsForSupplement.map(({event:e})=>{
      const d=reviewByEdition.get(e.id);
      return {id:e.id,revision:e.revision,sha256:e.sha256,sourceSha256:e.sourceSha256,createdAt:e.createdAt,sourceChanged:e.sourceSha256!==currentSourceSha256,
        review:d?{id:d.id,revision:d.revision,sha256:d.sha256,decision:d.decision,createdAt:d.createdAt}:null};
    });
    const requests=new Map(editionsForSupplement.map(({event})=>[event.id,event.report.supplement.requestedCents as string]));
    const submissions=(submittedBySupplement.get(supplementId)??[]).map(({event:s})=>{
      const amount=requests.get(s.editionId);
      if(amount===undefined)throw new ApiError('HANDOFF_INTEGRITY',503,'The submitted edition is unavailable.');
      return submissionEntry(s,amount,lifecycle.get(s.id)??[],threads.get(s.id)??[],determinations.get(s.id)??[],allocations);
    });
    const latest=editions.at(-1)!,dispatched=submissions.find(s=>s.editionId===latest.id);
    const nextAction=latest.sourceChanged?'prepare_new_edition':!latest.review?'independent_review':
      latest.review.decision==='return'?'revise_returned_edition':dispatched?.nextAction??'record_external_submission';
    result.set(supplementId,{currentSourceSha256,nextAction,editions,submissions});
  }
  return result;
}
