import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {bad,headPin,sha,wording,type V} from '../claims/amendment-base.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperConflict,workpaperCorrupt} from './contract-facts.js';
import {adjustmentBasis,classPin} from './cost-adjustment-journal.js';
import {datedAdjustments,retainedAdjustmentAccess} from './cost-adjustments.js';
import {classAccess,type ClassificationReceipt} from './cost-classification.js';
import {costCategory} from './cost-inventory.js';
import {categoryOverlap,overlapInputs,retainedOverlap,sourcedOverlaps} from './forecast-overlap.js';
import {commitmentHistory,commitmentSource,datedCommitments,groupCommitments} from './observed-commitments.js';
import {costCategories} from './recognition-policies.js';

export const forecastTable='roof_ops.wip_forecast_detail_event';
export const forecastPin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256,apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/forecasts/'+e.cutoff+'/revisions/'+e.revision});
const adjustmentPin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256,apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/cost-classifications/'+e.cutoff+'/adjustments/revisions/'+e.revision});
export const forecastMoney=['actualCents','eligibleActualCents','commitmentCents','eligibleCommitmentCents','remainingEstimateCents','eligibleRemainingEstimateCents','toCompleteCents','eligibleToCompleteCents','forecastCents','eligibleForecastCents'];
const signed=(n:unknown)=>typeof n==='string'&&/^(0|-?[1-9]\d{0,14})$/.test(n);
const within=(a:bigint,b:bigint)=>b>=0n?a>=0n&&a<=b:a<=0n&&a>=b;
type History=Awaited<ReturnType<typeof datedAdjustments>>;
export function forecastInput(p:V):V{
  const required=['action','expectedRevision','expectedSha256','basisSha256','categories','reason'];
  exact(p,[...required,'overlaps'],required);const h=headPin(p);
  if(p.action!=='prepare_forecast'||!sha(p.basisSha256)||!Array.isArray(p.categories)||p.categories.length!==costCategories.length||!h.expectedRevision&&p.reason!==null)return bad('Enter a remaining forecast for each cost category on the exact cutoff basis.');
  const categories=costCategories.map(category=>{
    const matches=p.categories.filter((r:V)=>r?.category===category);if(matches.length!==1)return bad('Enter each cost category once.');const r=matches[0];
    exact(r,['category','eligibleCommitmentCents','remainingEstimateCents','eligibleRemainingEstimateCents','basis']);
    if(![r.eligibleCommitmentCents,r.remainingEstimateCents,r.eligibleRemainingEstimateCents].every(signed)||BigInt(r.eligibleCommitmentCents)<0n||
      !within(BigInt(r.eligibleRemainingEstimateCents),BigInt(r.remainingEstimateCents)))return bad('Enter signed whole cents and keep eligible estimates within the estimate for their category.');
    return {category,eligibleCommitmentCents:r.eligibleCommitmentCents,remainingEstimateCents:r.remainingEstimateCents,eligibleRemainingEstimateCents:r.eligibleRemainingEstimateCents,
      basis:sourceParagraph(r.basis,1000,'the remaining forecast and its eligibility basis')};
  });return {action:p.action,...h,basisSha256:p.basisSha256,categories,...(Object.hasOwn(p,'overlaps')?{overlaps:overlapInputs(p.overlaps)}:{}),
    reason:h.expectedRevision?wording(p.reason,500,'the reason for this forecast revision'):null};
}
const toCmd=(r:V)=>({category:r.category,eligibleCommitmentCents:r.eligibleCommitmentCents,remainingEstimateCents:r.remainingEstimateCents,eligibleRemainingEstimateCents:r.eligibleRemainingEstimateCents,basis:r.basis});
async function basis(c:PoolClient,job:V,cl:ClassificationReceipt,a:History['history'],items:V[],scope:V){
  const original=cl.event,adjustments=a.records.filter(r=>r.event.classification.sha256===original.sha256),adjustment=adjustments.at(-1)?.event;
  const cost=a.bases.get(original.revision)??await adjustmentBasis(c,job,original);
  const categoryData=costCategories.map(category=>{
    let actual=0n,eligible=0n,commitment=0n;for(const row of cost.costs.values())if(costCategory(row.source.category)===category)for(const part of row.buckets.values()){
      if(part.disposition!=='reversed')actual+=BigInt(part.amountCents);if(part.disposition==='eligible')eligible+=BigInt(part.amountCents);
    }
    for(const group of items)if(group.status==='available'&&group.source.category===category)commitment+=BigInt(group.source.remainingCents);
    return {category,actualCents:String(actual),eligibleActualCents:String(eligible),commitmentCents:String(commitment)};
  });
  const fields={classification:classPin(original),adjustment:adjustment?adjustmentPin(adjustment):null,categories:categoryData,scope,conflicts:items.some(g=>g.status==='conflict')};
  return {...fields,sha256:proposalHash({...fields,commitments:items})};
}
export function forecastValues(parts:V[],inputs:V[],selection?:V[],commitments:V[]=[]){
  const overlaps=selection===undefined?undefined:sourcedOverlaps(selection,commitments),keys=overlaps?[...forecastMoney,'overlapCents','eligibleOverlapCents']:forecastMoney;
  const totals:V=Object.fromEntries(keys.map(k=>[k,'0']));
  const categories=parts.map((part,i)=>{
    const d=inputs[i]!,committed=BigInt(part.commitmentCents),eligibleCommitted=BigInt(d.eligibleCommitmentCents);
    if(d.category!==part.category||eligibleCommitted>committed)return workpaperConflict('The eligible commitment cannot exceed its reviewed outstanding amount in this category.');
    const eliminated=overlaps?categoryOverlap(part,d,overlaps):{gross:0n,eligible:0n};
    const toComplete=committed+BigInt(d.remainingEstimateCents)-eliminated.gross,eligibleToComplete=eligibleCommitted+BigInt(d.eligibleRemainingEstimateCents)-eliminated.eligible;
    const r:V={...part,...d,...(overlaps?{overlapCents:String(eliminated.gross),eligibleOverlapCents:String(eliminated.eligible)}:{}),toCompleteCents:String(toComplete),eligibleToCompleteCents:String(eligibleToComplete),forecastCents:String(BigInt(part.actualCents)+toComplete),
      eligibleForecastCents:String(BigInt(part.eligibleActualCents)+eligibleToComplete)};
    for(const k of keys)totals[k]=String(BigInt(totals[k])+BigInt(r[k]));return r;
  });return {categories,totals,...(overlaps?{overlaps}:{})};
}
export async function currentForecastBasis(c:PoolClient,now:RequestContext,job:V,cutoff:string,h:History){
  const actual=await datedCommitments(c,now,job,cutoff),cl=h.classes.at(-1),inventory=h.inventories.at(-1)?.event,assignment=h.assignments.at(-1)?.event;
  if(!cl||cl.event.inventory.sha256!==inventory?.sha256||cl.inventory.event.assignment.sha256!==assignment?.sha256||!classAccess(now,cl).visible)return {basis:null,items:[] as V[],usable:false};
  const last=h.history.records.filter(a=>a.event.classification.sha256===cl.event.sha256).at(-1);
  if(last&&!retainedAdjustmentAccess(now,h.history,last).visible)return {basis:null,items:[] as V[],usable:false};
  const b=await basis(c,job,cl,h.history,actual.items,actual.scope);
  return {basis:b,items:actual.items,usable:!actual.restricted&&!b.conflicts&&!h.history.bases.get(cl.event.revision)?.closed};
}
export type ForecastReceipt={event:V;cl:ClassificationReceipt;adjustments:V[];privateProof:boolean;requestKey:string;requestSha256:string};
export function forecastAccess(now:RequestContext,r:ForecastReceipt){
  const v=classAccess(now,r.cl),e=r.event;return {visible:v.visible&&(!r.privateProof||now.grants.includes('documents:read')),summary:v.summary?{id:e.id,revision:e.revision,sha256:e.sha256,totals:e.totals}:null};
}
export async function forecastHistory(c:PoolClient,job:V,cutoff:string,through?:number){
  const rows=(await c.query('SELECT *,cutoff::text AS day FROM '+forecastTable+' WHERE job_id=$1 AND cutoff=$2 AND ($3::int IS NULL OR revision<=$3) ORDER BY revision',[job.id,cutoff,through??null])).rows;
  const out:ForecastReceipt[]=[],proofs=new Map<string,{source:V;private:boolean}>(),dated=new Map<number,History>();
  for(const r of rows){
    const e=r.event,prev=out.at(-1)?.event,n=e.adjustment?.revision??0;
    if(e.id!==r.id||e.jobId!==job.id||r.job_id!==job.id||e.customerId!==job.customerId||r.customer_id!==job.customerId||e.branchId!==job.branchId||r.branch_id!==job.branchId||e.cutoff!==cutoff||
      r.day!==cutoff||e.revision!==r.revision||e.revision!==(prev?.revision??0)+1||e.previousSha256!==r.previous_sha256||e.previousSha256!==(prev?.sha256??null)||
      e.actor!==r.actor||e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256||!['available','restricted'].includes(e.scope?.external))return workpaperCorrupt();
    let h=dated.get(n);if(!h){h=await datedAdjustments(c,job,cutoff,n);dated.set(n,h);}
    const cl=h.classes[r.classification_revision-1];if(!cl||cl.event.sha256!==r.classification_sha256||proposalHash(e.classification)!==proposalHash(classPin(cl.event)))return workpaperCorrupt();
    const adjustments=h.history.records.filter(r=>r.event.classification.sha256===cl.event.sha256).map(r=>r.event);
    let privateProof=adjustments.some(a=>a.evidence.kind==='job_document');const reports=[];
    for(const g of e.commitments)for(const s of g.reports){let proof=proofs.get(s.sha256);if(!proof){
      const retained=(await commitmentHistory(c,job,s.sourceId,s.revision)).at(-1)?.event;
      if(retained?.status!=='verified'||retained.sha256!==s.sha256||retained.data.asOfDate>cutoff)return workpaperCorrupt();
      proof={source:commitmentSource(retained),private:retained.data.evidence.kind==='job_document'};proofs.set(s.sha256,proof);}
      if(proposalHash(proof.source)!==proposalHash(s))return workpaperCorrupt();reports.push(proof.source);privateProof||=proof.private;
    }
    const groups=groupCommitments(reports),b=await basis(c,job,cl,h.history,groups,e.scope);
    if(b.conflicts||b.sha256!==e.basisSha256||proposalHash(groups)!==proposalHash(e.commitments)||proposalHash(b.adjustment)!==proposalHash(e.adjustment))return workpaperCorrupt();
    const hasOverlaps=Object.hasOwn(e,'overlaps');
    const cmd=forecastInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,basisSha256:b.sha256,categories:e.categories.map(toCmd),
      ...(hasOverlaps?{overlaps:e.overlaps.map(retainedOverlap)}:{}),reason:e.reason});
    const amounts=forecastValues(b.categories,cmd.categories,cmd.overlaps,groups);
    if(proposalHash({jobId:job.id,cutoff,...cmd})!==r.request_sha256||proposalHash(amounts)!==proposalHash({categories:e.categories,totals:e.totals,...(hasOverlaps?{overlaps:e.overlaps}:{})}))return workpaperCorrupt();
    out.push({event:{...e,sha256:r.event_sha256},cl,adjustments,privateProof,requestKey:r.request_key,requestSha256:r.request_sha256});
  }return out;
}
