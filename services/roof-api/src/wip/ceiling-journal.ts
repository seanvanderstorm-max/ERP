import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {bad,evidence,headPin,sha,verifyPrivateEvidence,type V} from '../claims/amendment-base.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {sourceDay} from '../claim-collections/mortgage-endorsements.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperCorrupt} from './contract-facts.js';
import {assessForecastBasis} from './forecast-cost-basis.js';
import {costToCostEarnings} from './illustrative-wip.js';
import {currentWorkpaperPair,marginPoint,pairVisible,readWorkpaperPair,type WorkpaperPair} from './margin-movement.js';

export const ceilingTable='roof_ops.wip_ceiling_review_event';
export const ceilingPin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256,apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/measurements/'+e.cutoff+'/completion-ceiling/revisions/'+e.revision,decision:e.decision,decisionDate:e.decisionDate});
export function ceilingInput(p:V):V{
  exact(p,['action','expectedRevision','expectedSha256','candidateSha256','decision','decisionDate','reason','evidence']);
  if(p.action!=='decide_ceiling'||!sha(p.candidateSha256)||!['apply_contract_ceiling','revise_forecast'].includes(p.decision))return bad('Choose the exact completion overage and its disposition.');
  return {action:p.action,...headPin(p),candidateSha256:p.candidateSha256,decision:p.decision,decisionDate:sourceDay(p.decisionDate),reason:sourceParagraph(p.reason,1000,'the dated controller decision and basis'),evidence:evidence(p.evidence)};
}
function ceilingBasis(pair:WorkpaperPair){
  const a=assessForecastBasis(pair.forecast),position=marginPoint(pair),price=BigInt(position.priceCents),actual=BigInt(a.eligibleActualCents),forecast=BigInt(a.eligibleForecastCents);
  if(!a.canMeasure||price<0n)return {candidate:null,candidateState:'unusable_basis'};
  if(actual<=forecast)return {candidate:null,candidateState:'within_ceiling'};
  const earned=costToCostEarnings(price,actual,forecast),d={position,policy:a.policy,classification:a.classification,adjustment:a.adjustment,eligibleActualCents:String(actual),eligibleForecastCents:String(forecast),
    excessActualCents:String(actual-forecast),rawProgressBasisPoints:a.progressBasisPoints,rawEarnedCents:String(earned),ceilingCents:String(price),excessEarnedCents:String(earned-price)};
  return {candidate:{...d,sha256:proposalHash(d)},candidateState:'available'};
}
export async function currentCeilingBasis(c:PoolClient,now:RequestContext,job:V,cutoff:string){
  const pair=await currentWorkpaperPair(c,job,cutoff);if(!pair)return {candidate:null,candidateState:'missing_basis',preparer:null};
  if(!pairVisible(now,pair))return {candidate:null,candidateState:'restricted',preparer:null};
  if(pair.price.event.data.assignment.sha256!==pair.forecast.cl.inventory.event.assignment.sha256)return {candidate:null,candidateState:'incompatible_basis',preparer:null};
  return {...ceilingBasis(pair),preparer:pair.forecast.event.actor};
}
export type CeilingReceipt={event:V;pair:WorkpaperPair;requestKey:string;requestSha256:string};
export const ceilingVisible=(now:RequestContext,r:CeilingReceipt)=>pairVisible(now,r.pair)&&(r.event.evidence.kind!=='job_document'||now.grants.includes('documents:read'));
export async function ceilingHistory(c:PoolClient,job:V,cutoff:string,through?:number){
  const rows=(await c.query('SELECT *,cutoff::text AS day FROM '+ceilingTable+' WHERE job_id=$1 AND cutoff=$2 AND ($3::int IS NULL OR revision<=$3) ORDER BY revision',[job.id,cutoff,through??null])).rows;
  const out:CeilingReceipt[]=[],pairs=new Map<string,WorkpaperPair>();
  for(const r of rows){
    const e=r.event,prev=out.at(-1)?.event,key=r.price_sha256+'/'+r.forecast_sha256;
    if(!e||e.id!==r.id||e.jobId!==job.id||r.job_id!==job.id||e.branchId!==job.branchId||r.branch_id!==job.branchId||e.customerId!==job.customerId||r.customer_id!==job.customerId||
      e.cutoff!==cutoff||r.day!==cutoff||e.revision!==r.revision||e.revision!==(prev?.revision??0)+1||e.previousSha256!==r.previous_sha256||e.previousSha256!==(prev?.sha256??null)||
      e.actor!==r.actor||e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256||(e.evidence.versionId??null)!==r.document_version_id||e.decisionDate<cutoff)return workpaperCorrupt();
    let pair=pairs.get(key);if(!pair){pair=await readWorkpaperPair(c,job,cutoff,r.price_revision,r.forecast_revision);pairs.set(key,pair);}
    if(pair.forecast.event.actor===e.actor||pair.price.event.sha256!==r.price_sha256||pair.forecast.event.sha256!==r.forecast_sha256)return workpaperCorrupt();
    const d=ceilingBasis(pair).candidate;if(!d||proposalHash(d)!==proposalHash(e.data))return workpaperCorrupt();
    const cmd=ceilingInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,candidateSha256:d.sha256,decision:e.decision,decisionDate:e.decisionDate,reason:e.reason,evidence:e.evidence});
    if(proposalHash({jobId:job.id,cutoff,...cmd})!==r.request_sha256)return workpaperCorrupt();await verifyPrivateEvidence(c,job.id,e.evidence,false);
    out.push({event:{...e,sha256:r.event_sha256},pair,requestKey:r.request_key,requestSha256:r.request_sha256});
  }return out;
}
