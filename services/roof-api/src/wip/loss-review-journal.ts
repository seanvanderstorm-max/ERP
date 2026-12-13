import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {bad,evidence,headPin,id,positive,sha,verifyPrivateEvidence,wording,type V} from '../claims/amendment-base.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {sourceDay} from '../claim-collections/mortgage-endorsements.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperCorrupt} from './contract-facts.js';
import {currentWorkpaperPair,marginPoint,pairVisible,readWorkpaperPair,type WorkpaperPair} from './margin-movement.js';

export const lossTable='roof_ops.wip_loss_review_event';
export const lossPin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256,apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/loss-reviews/'+e.cutoff+'/revisions/'+e.revision});
const treatments=['monitor_loss','revise_forecast','refer_for_accounting_review'];
export function lossInput(p:V):V{
  const shared=['action','expectedRevision','expectedSha256','reason','evidence'];
  const common={action:p.action,...headPin(p),reason:sourceParagraph(p.reason,1000,'the loss evidence and basis for the decision'),evidence:evidence(p.evidence)};
  if(p.action==='route_loss'){exact(p,[...shared,'priceRevision','priceSha256','forecastRevision','forecastSha256','owner','routedDate','dueDate']);
    if(!positive(p.priceRevision)||!positive(p.forecastRevision)||!sha(p.priceSha256)||!sha(p.forecastSha256))return bad('Select the exact gross signed price and forecast.');
    const routedDate=sourceDay(p.routedDate),dueDate=p.dueDate===null?null:sourceDay(p.dueDate);if(dueDate&&dueDate<routedDate)return bad('Use a due date on or after the referral.');
    return {...common,priceRevision:p.priceRevision,priceSha256:p.priceSha256,forecastRevision:p.forecastRevision,forecastSha256:p.forecastSha256,
      owner:wording(p.owner,160,'a named controller or accounting desk'),routedDate,dueDate};}
  exact(p,[...shared,'targetId','targetSha256','reviewDate','treatment']);if(p.action!=='review_loss'||!sha(p.targetSha256)||!treatments.includes(p.treatment))return bad('Select a routed loss and a supported controller disposition.');
  return {...common,targetId:id(p.targetId),targetSha256:p.targetSha256,reviewDate:sourceDay(p.reviewDate),treatment:p.treatment};
}
export async function latestLossPosition(c:PoolClient,now:RequestContext,job:V,cutoff:string){
  const pair=await currentWorkpaperPair(c,job,cutoff);if(!pair)return {candidate:null,candidateState:'missing_basis'};
  if(!pairVisible(now,pair))return {candidate:null,candidateState:'restricted'};
  if(pair.price.event.data.assignment.sha256!==pair.forecast.cl.inventory.event.assignment.sha256)return {candidate:null,candidateState:'incompatible_basis'};
  const position=marginPoint(pair),margin=BigInt(position.marginCents);return {candidate:{...position,exposureCents:String(margin<0n?-margin:0n)},candidateState:'available'};
}
export type LossReceipt={event:V;pair:WorkpaperPair;privateProof:boolean;requestKey:string;requestSha256:string};
export const lossVisible=(now:RequestContext,r:LossReceipt)=>pairVisible(now,r.pair)&&(!r.privateProof||now.grants.includes('documents:read'));
export async function lossHistory(c:PoolClient,job:V,cutoff:string,through?:number){
  const rows=(await c.query('SELECT *,cutoff::text AS day FROM '+lossTable+' WHERE job_id=$1 AND cutoff=$2 AND ($3::int IS NULL OR revision<=$3) ORDER BY revision',[job.id,cutoff,through??null])).rows;
  const records:LossReceipt[]=[],pairs=new Map<string,WorkpaperPair>();let open:LossReceipt|null=null;
  for(const r of rows){
    const e=r.event,prev=records.at(-1)?.event,key=r.price_sha256+'/'+r.forecast_sha256;
    if(!e||e.id!==r.id||e.lossId!==r.loss_id||e.jobId!==job.id||r.job_id!==job.id||e.branchId!==job.branchId||r.branch_id!==job.branchId||e.customerId!==job.customerId||r.customer_id!==job.customerId||
      e.cutoff!==cutoff||r.day!==cutoff||e.revision!==r.revision||e.revision!==(prev?.revision??0)+1||e.previousSha256!==r.previous_sha256||e.previousSha256!==(prev?.sha256??null)||
      e.actor!==r.actor||e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256||(e.evidence.versionId??null)!==r.document_version_id)return workpaperCorrupt();
    let pair=pairs.get(key);if(!pair){pair=await readWorkpaperPair(c,job,cutoff,r.price_revision,r.forecast_revision);pairs.set(key,pair);}
    const point=marginPoint(pair);if(point.price.sha256!==r.price_sha256||point.forecast.sha256!==r.forecast_sha256||proposalHash(e.position)!==proposalHash(point)||
      BigInt(point.marginCents)>=0n||e.exposureCents!==String(-BigInt(point.marginCents)))return workpaperCorrupt();
    const head={action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,reason:e.reason,evidence:e.evidence};let proof=e.evidence.kind==='job_document',cmd:V;
    if(e.action==='route_loss'){
      if(open||e.lossId!==e.id||e.routedDate<cutoff||e.target!==null||e.treatment!==null||e.reviewDate!==null)return workpaperCorrupt();
      cmd=lossInput({...head,priceRevision:r.price_revision,priceSha256:r.price_sha256,forecastRevision:r.forecast_revision,forecastSha256:r.forecast_sha256,owner:e.owner,routedDate:e.routedDate,dueDate:e.dueDate});
    }else{
      const target:V|undefined=(open as LossReceipt|null)?.event;if(!target||e.lossId!==target.id||e.actor===target.actor||e.reviewDate<target.routedDate||proposalHash(e.target)!==proposalHash(lossPin(target))||
        proposalHash(e.position)!==proposalHash(target.position)||e.owner!==target.owner||e.routedDate!==target.routedDate||e.dueDate!==target.dueDate)return workpaperCorrupt();
      cmd=lossInput({...head,targetId:target.id,targetSha256:target.sha256,reviewDate:e.reviewDate,treatment:e.treatment});proof||=open!.privateProof;
    }
    if(proposalHash({jobId:job.id,cutoff,...cmd})!==r.request_sha256)return workpaperCorrupt();await verifyPrivateEvidence(c,job.id,e.evidence,false);
    const entry:LossReceipt={event:{...e,sha256:r.event_sha256},pair,privateProof:proof,requestKey:r.request_key,requestSha256:r.request_sha256};records.push(entry);open=e.action==='route_loss'?entry:null;
  }return records;
}
export function lossItems(records:LossReceipt[]){
  const items=new Map<string,{lossId:string;status:string;routing:LossReceipt;review:LossReceipt|null}>();
  for(const r of records){const e=r.event;if(e.action==='route_loss')items.set(e.id,{lossId:e.id,status:'open',routing:r,review:null});else{const entry=items.get(e.lossId)??workpaperCorrupt();entry.status='reviewed';entry.review=r;}}return [...items.values()];
}
