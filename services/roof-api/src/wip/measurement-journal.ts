import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {bad,headPin,id,sha,type V} from '../claims/amendment-base.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperCorrupt} from './contract-facts.js';
import {ceilingHistory,ceilingPin,ceilingVisible,type CeilingReceipt} from './ceiling-journal.js';
import {assessForecastBasis} from './forecast-cost-basis.js';
import {costToCostEarnings} from './illustrative-wip.js';
import {currentWorkpaperPair,marginPoint,pairVisible,readWorkpaperPair,type WorkpaperPair} from './margin-movement.js';

export const measureTable='roof_ops.wip_measurement_review_event';
export const measurePin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256,apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/measurements/'+e.cutoff+'/revisions/'+e.revision});
export function measurementInput(p:V):V{
  const shared=['action','expectedRevision','expectedSha256','reason'],head=headPin(p),reason=sourceParagraph(p.reason,1000,'the measurement or review basis');
  if(p.action==='prepare_measurement'){exact(p,[...shared,'candidateSha256']);if(!sha(p.candidateSha256))return bad('Select the exact calculated measurement.');
    return {action:p.action,...head,candidateSha256:p.candidateSha256,reason};}
  exact(p,[...shared,'targetId','targetSha256','decision']);if(p.action!=='review_measurement'||!sha(p.targetSha256)||!['accept','return'].includes(p.decision))return bad('Select the prepared measurement and an independent decision.');
  return {action:p.action,...head,targetId:id(p.targetId),targetSha256:p.targetSha256,decision:p.decision,reason};
}
export type MeasurementReceipt={event:V;pair:WorkpaperPair;prior:MeasurementReceipt|null;ceiling:CeilingReceipt|null;requestKey:string;requestSha256:string};
export function measurementVisible(now:RequestContext,r:MeasurementReceipt){
  let selected:MeasurementReceipt|null=r;while(selected){if(!pairVisible(now,selected.pair)||selected.ceiling&&!ceilingVisible(now,selected.ceiling))return false;selected=selected.prior;}return true;
}
export function priorMeasurement(rows:MeasurementReceipt[],cutoff:string){
  let selected:MeasurementReceipt|null=null;for(const r of rows){
    if(r.event.decision==='accept'&&r.event.cutoff<=cutoff&&(!selected||r.event.cutoff>=selected.event.cutoff))selected=r;
  }return selected;
}
export function measurementData(pair:WorkpaperPair,prior:MeasurementReceipt|null,ceiling:CeilingReceipt|null=null){
  const position=marginPoint(pair),assessment=assessForecastBasis(pair.forecast),exceptions=assessment.exceptions.map(r=>({...r})),price=BigInt(position.priceCents);
  if(price<0n)exceptions.push({code:'negative_signed_price_review',severity:'blocking',amountCents:String(price),message:'Review the negative total signed price before calculating earned work.'});
  const actual=BigInt(assessment.eligibleActualCents),forecast=BigInt(assessment.eligibleForecastCents),canCalculate=assessment.canMeasure&&price>=0n,over=canCalculate&&actual>forecast;
  const capped=over&&ceiling?.event.decision==='apply_contract_ceiling';
  if(over)exceptions.push(capped?{code:'completion_ceiling_applied',severity:'review',amountCents:String(actual-forecast),message:'The controller approved limiting cumulative earned work to the signed contract price.'}:
    {code:'completion_ceiling_review_required',severity:'blocking',amountCents:String(actual-forecast),message:'Eligible actual cost exceeds the forecast. The completion ceiling requires controller review.'});
  const raw=canCalculate?costToCostEarnings(price,actual,forecast):null,earned=capped?price:canCalculate&&!over?raw:null,previous=prior?.event.data.earnedCents??'0';
  const data={status:!canCalculate?'unusable_basis':over&&!capped?'ceiling_review_required':'available',position,policy:assessment.policy,classification:assessment.classification,adjustment:assessment.adjustment,
    ...(ceiling?{ceiling:ceilingPin(ceiling.event)}:{}),
    basisPath:assessment.forecast.apiPath+'/cost-basis',eligibleActualCents:assessment.eligibleActualCents,eligibleForecastCents:assessment.eligibleForecastCents,
    rawProgressBasisPoints:assessment.progressBasisPoints,rawEarnedCents:raw===null?null:String(raw),earnedCents:earned===null?null:String(earned),prior:prior?measurePin(prior.event):null,
    priorEarnedCents:previous,adjustmentCents:earned===null?null:String(earned-BigInt(previous)),exceptions};return {...data,sha256:proposalHash(data)};
}
export async function measurementCandidate(c:PoolClient,now:RequestContext,job:V,cutoff:string,rows:MeasurementReceipt[]){
  const pair=await currentWorkpaperPair(c,job,cutoff);if(!pair)return {candidate:null,candidateState:'missing_basis'};const prior=priorMeasurement(rows,cutoff);
  if(!pairVisible(now,pair)||prior&&!measurementVisible(now,prior))return {candidate:null,candidateState:'restricted'};
  if(pair.price.event.data.assignment.sha256!==pair.forecast.cl.inventory.event.assignment.sha256)return {candidate:null,candidateState:'incompatible_basis'};
  const ceiling=(await ceilingHistory(c,job,cutoff)).filter(r=>r.pair.forecast.event.sha256===pair.forecast.event.sha256&&r.pair.price.event.sha256===pair.price.event.sha256).at(-1)??null;
  if(ceiling&&!ceilingVisible(now,ceiling))return {candidate:null,candidateState:'restricted'};
  return {candidate:measurementData(pair,prior,ceiling),candidateState:'available'};
}
export async function measurementHistory(c:PoolClient,job:V,through?:number){
  const rows=(await c.query('SELECT *,cutoff::text AS day FROM '+measureTable+' WHERE job_id=$1 AND ($2::int IS NULL OR revision<=$2) ORDER BY revision',[job.id,through??null])).rows;
  const history:MeasurementReceipt[]=[],pending=new Map<string,MeasurementReceipt>(),pairs=new Map<string,WorkpaperPair>();
  for(const r of rows){
    const e=r.event,prev=history.at(-1)?.event,key=r.price_sha256+'/'+r.forecast_sha256;
    if(!e||e.id!==r.id||e.jobId!==job.id||r.job_id!==job.id||e.branchId!==job.branchId||r.branch_id!==job.branchId||e.customerId!==job.customerId||r.customer_id!==job.customerId||
      e.cutoff!==r.day||e.revision!==r.revision||e.revision!==(prev?.revision??0)+1||e.previousSha256!==r.previous_sha256||e.previousSha256!==(prev?.sha256??null)||
      e.actor!==r.actor||e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256)return workpaperCorrupt();
    let pair=pairs.get(key);if(!pair){pair=await readWorkpaperPair(c,job,e.cutoff,r.price_revision,r.forecast_revision);pairs.set(key,pair);}
    if(pair.price.event.sha256!==r.price_sha256||pair.forecast.event.sha256!==r.forecast_sha256)return workpaperCorrupt();
    const original=pending.get(e.cutoff),head={action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,reason:e.reason};
    let prior:MeasurementReceipt|null,cmd:V;let ceiling:CeilingReceipt|null=null;
    if(e.action==='prepare_measurement'){
      if(e.data.ceiling){const r=(await ceilingHistory(c,job,e.cutoff,e.data.ceiling.revision)).at(-1);
        if(!r||r.event.sha256!==e.data.ceiling.sha256||r.pair.forecast.event.sha256!==pair.forecast.event.sha256||r.pair.price.event.sha256!==pair.price.event.sha256)return workpaperCorrupt();ceiling=r;}
      prior=priorMeasurement(history,e.cutoff);const data=measurementData(pair,prior,ceiling);
      if(original||e.target!==null||e.decision!==null||data.status!=='available'||proposalHash(e.data)!==proposalHash(data))return workpaperCorrupt();
      cmd=measurementInput({...head,candidateSha256:data.sha256});
    }else{
      if(!original||e.actor===original.event.actor||proposalHash(e.target)!==proposalHash(measurePin(original.event))||proposalHash(e.data)!==proposalHash(original.event.data))return workpaperCorrupt();
      prior=original.prior;ceiling=original.ceiling;if(e.decision==='accept'&&priorMeasurement(history,e.cutoff)?.event.sha256!==prior?.event.sha256)return workpaperCorrupt();
      cmd=measurementInput({...head,targetId:original.event.id,targetSha256:original.event.sha256,decision:e.decision});
    }
    if(proposalHash({jobId:job.id,cutoff:e.cutoff,...cmd})!==r.request_sha256)return workpaperCorrupt();
    const entry={event:{...e,sha256:r.event_sha256},pair,prior,ceiling,requestKey:r.request_key,requestSha256:r.request_sha256};history.push(entry);if(e.action==='prepare_measurement')pending.set(e.cutoff,entry);else pending.delete(e.cutoff);
  }return history;
}
