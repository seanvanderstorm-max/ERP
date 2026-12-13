import {validDueDate} from './claim-worksheet-questions.mjs';
import {digest,eventPin,same,uid,validPin} from './collection-applications.mjs';
import {amendmentText,signatureEvidence,validBaseEvidence} from './customer-amendments.mjs';
import {forecastText} from './wip-forecast.mjs';
import {marginPointValid} from './wip-margin-movement.mjs';
import {signedCents} from './wip-price-bridge.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
export const lossPath=(j,cutoff)=>'/v1/jobs/'+j.id+'/wip-workpaper/loss-reviews/'+cutoff;
export const lossQueuePath=branch=>'/v1/branches/'+branch+'/wip-loss-reviews';
export const treatments={monitor_loss:'Monitor loss',revise_forecast:'Revise forecast',refer_for_accounting_review:'Refer for accounting review'};
const exposure=point=>String(BigInt(point.marginCents)<0n?-BigInt(point.marginCents):0n);
const validPosition=(p,j,cutoff)=>p&&marginPointValid(p,j,cutoff,p.price?.revision,p.forecast?.revision);
export async function verifiedLossEvent(e,job,cutoff){
  if(!validPin(e)||e.jobId!==job.id||e.branchId!==job.branchId||e.customerId!==job.customerId||e.cutoff!==cutoff||!uid(e.lossId)||e.financialEffect!=='none'||!validPosition(e.position,job,cutoff)||
    e.exposureCents!==exposure(e.position)||e.exposureCents==='0'||typeof e.owner!=='string'||!e.owner.trim()||!validDueDate(e.routedDate)||e.routedDate<cutoff||e.dueDate!==null&&(!validDueDate(e.dueDate)||e.dueDate<e.routedDate)||
    !e.actor||!Number.isFinite(Date.parse(e.createdAt))||!e.reason?.trim()||!validBaseEvidence(e.evidence)||(e.revision===1?e.previousSha256!==null:!digest(e.previousSha256)))return false;
  if(e.action==='route_loss'){if(e.id!==e.lossId||e.target!==null||e.reviewDate!==null||e.treatment!==null)return false;}
  else if(e.action!=='review_loss'||!validPin(e.target)||e.target.id!==e.lossId||e.target.apiPath!==lossPath(job,cutoff)+'/revisions/'+e.target.revision||!validDueDate(e.reviewDate)||e.reviewDate<e.routedDate||!Object.hasOwn(treatments,e.treatment))return false;
  const {sha256,...body}=e;return await handoffReportHash(body)===sha256;
}
export async function verifiedLossReview(r,job,cutoff){
  if(r?.jobId!==job.id||r.cutoff!==cutoff||r.financialEffect!=='none'||!Array.isArray(r.items)||!Number.isSafeInteger(r.revision)||r.revision<0||(r.revision?!digest(r.sha256):r.sha256!==null)||
    typeof r.canRoute!=='boolean'||typeof r.canReview!=='boolean'||!['available','missing_basis','incompatible_basis','restricted'].includes(r.candidateState))return false;
  if(r.candidateState==='available'){if(!validPosition(r.candidate,job,cutoff)||r.candidate.exposureCents!==exposure(r.candidate))return false;}else if(r.candidate!==null||r.canRoute)return false;
  const ids=new Set();for(const item of r.items){
    const a=item.routing,b=item.review;if(!await verifiedLossEvent(a,job,cutoff)||a.action!=='route_loss'||item.lossId!==a.lossId||ids.has(a.id))return false;
    if(b){if(!await verifiedLossEvent(b,job,cutoff)||b.action!=='review_loss'||item.status!=='reviewed'||!same(eventPin(a),eventPin(b.target))||!same(a.position,b.position)||b.actor===a.actor)return false;}
    else if(item.status!=='open')return false;ids.add(a.id);
  }return true;
}
export function lossCommand(r,mode,target,d,today){
  const common={action:mode,expectedRevision:r.revision,expectedSha256:r.sha256,reason:forecastText(d.reason,1000,'the reason and supporting facts'),evidence:signatureEvidence(d.evidence)};
  if(mode==='route_loss'){
    const p=r.candidate,owner=amendmentText(d.owner,160,'the controller responsible for this loss'),date=d.routedDate,due=d.dueDate||null;
    if(!r.canRoute||!p||p.exposureCents==='0'||!validDueDate(date)||date<r.cutoff||date>today||due!==null&&(!validDueDate(due)||due<date))throw Error('Choose an actual routing date through today and a due date on or after routing.');
    return {...common,owner,routedDate:date,dueDate:due,priceRevision:p.price.revision,priceSha256:p.price.sha256,forecastRevision:p.forecast.revision,forecastSha256:p.forecast.sha256};
  }
  if(mode!=='review_loss'||!r.canReview||!target||!Object.hasOwn(treatments,d.treatment)||!validDueDate(d.reviewDate)||d.reviewDate<target.routedDate||d.reviewDate>today)throw Error('Choose an open loss, its treatment and the actual controller review date.');
  return {...common,targetId:target.id,targetSha256:target.sha256,treatment:d.treatment,reviewDate:d.reviewDate};
}
export function validLossQueue(r,branch,status,after){
  if(!Array.isArray(r?.items)||r.items.length>25)return false;let last=after;
  for(const row of r.items){if(!uid(row.jobId)||!uid(row.lossId)||last&&last>=row.lossId||!validDueDate(row.cutoff)||!['open','reviewed'].includes(row.status)||status!=='all'&&row.status!==status||!row.owner||
    !validPin(row.source)||!signedCents(row.exposureCents)||BigInt(row.exposureCents)<=0n||row.apiPath!==lossPath({id:row.jobId},row.cutoff)||row.source.apiPath!==row.apiPath+'/revisions/'+row.source.revision||row.branchId!==undefined&&row.branchId!==branch)return false;last=row.lossId;}
  return r.nextAfterId===null||!!r.items.length&&r.nextAfterId===last;
}
