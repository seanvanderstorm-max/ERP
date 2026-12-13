import type {PoolClient} from 'pg';
import {bad,evidence,headPin,id,positive,sha,verifyPrivateEvidence,type V} from '../claims/amendment-base.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {sourceDay} from '../claim-collections/mortgage-endorsements.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {printedCode,workpaperConflict,workpaperCorrupt} from './contract-facts.js';
import {costCategory} from './cost-inventory.js';
import type {ClassificationReceipt} from './cost-classification.js';
import {policyHistory} from './recognition-policies.js';

export const adjustmentTable='roof_ops.wip_cost_adjustment_event';
const adjust='adjust_cost',voidAction='void_cost_adjustment',close='close_adjustment_basis';
const states=['eligible','excluded','awaiting_evidence'];
const pin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256});
export const classPin=(e:V)=>({...pin(e),apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/cost-classifications/'+e.cutoff+'/revisions/'+e.revision});
const bucketKey=(d:string,code:string|null)=>JSON.stringify([d,code]);
const ruleCode=(v:unknown)=>v===null?null:printedCode(v);
export function adjustmentInput(p:V):V{
  const shared=['action','expectedRevision','expectedSha256','classificationRevision','classificationSha256','adjustmentDate','reason','evidence'];
  const head=headPin(p);if(!positive(p.classificationRevision)||!sha(p.classificationSha256)||![adjust,voidAction,close].includes(p.action))return bad('Choose an exact cost classification and a supported correction.');
  const common={action:p.action,...head,classificationRevision:p.classificationRevision,classificationSha256:p.classificationSha256,adjustmentDate:sourceDay(p.adjustmentDate),
    reason:sourceParagraph(p.reason,1000,'the reason and basis for this correction'),evidence:evidence(p.evidence)};
  if(p.action===adjust){
    exact(p,[...shared,'key','kind','amountCents','fromDisposition','fromRuleCode','toDisposition','toRuleCode']);
    if(!sha(p.key)||!['reverse','reclassify'].includes(p.kind)||typeof p.amountCents!=='string'||!/^-?[1-9]\d{0,18}$/.test(p.amountCents)||!states.includes(p.fromDisposition)||
      (p.kind==='reverse'?(p.toDisposition!==null||p.toRuleCode!==null):!states.includes(p.toDisposition)))return bad('Choose the source bucket, signed nonzero cents and a valid destination or reversal.');
    return {...common,key:p.key,kind:p.kind,amountCents:p.amountCents,fromDisposition:p.fromDisposition,fromRuleCode:ruleCode(p.fromRuleCode),toDisposition:p.toDisposition,toRuleCode:ruleCode(p.toRuleCode)};
  }
  if(p.action===voidAction){exact(p,[...shared,'targetId','targetSha256']);if(!sha(p.targetSha256))return bad('Choose the exact adjustment to void.');return {...common,targetId:id(p.targetId),targetSha256:p.targetSha256};}
  exact(p,shared);return common;
}
type Bucket={disposition:string;ruleCode:string|null;amountCents:string};
type Cost={source:V;buckets:Map<string,Bucket>;applicableRules:V[]};
export type AdjustmentBasis={costs:Map<string,Cost>;active:Map<string,V>;closed:boolean;lastDate:string|null};
export async function adjustmentBasis(c:PoolClient,job:V,classification:V):Promise<AdjustmentBasis>{
  const family=(await policyHistory(c,job.branchId,classification.policy.policyId,classification.policy.revision)).at(-1)?.event;
  if(!family||family.sha256!==classification.policy.sha256)return workpaperCorrupt();
  const costs=new Map<string,Cost>();for(const item of classification.items){
    const buckets=new Map<string,Bucket>();
    for(const part of item.portions??[item]){const k=bucketKey(part.disposition,part.ruleCode),prior=buckets.get(k);buckets.set(k,{disposition:part.disposition,ruleCode:part.ruleCode,amountCents:String(BigInt(prior?.amountCents??'0')+BigInt(part.amountCents))});}
    costs.set(item.key,{source:item.source,buckets,applicableRules:family.data.rules.filter((r:V)=>r.category==='all'||r.category===costCategory(item.source.category))});
  }
  return {costs,active:new Map(),closed:false,lastDate:null};
}
export function adjustmentTotals(basis:AdjustmentBasis){
  const buckets:Record<string,bigint>={eligible:0n,excluded:0n,awaiting_evidence:0n,reversed:0n};
  for(const cost of basis.costs.values())for(const b of cost.buckets.values())buckets[b.disposition]!+=BigInt(b.amountCents);
  return {adjustedTotals:{sourceCents:String(buckets.eligible!+buckets.excluded!+buckets.awaiting_evidence!),eligibleCents:String(buckets.eligible!),excludedCents:String(buckets.excluded!),awaitingEvidenceCents:String(buckets.awaiting_evidence!)},
    reversedCents:String(buckets.reversed)};
}
export function applyCostAdjustment(basis:AdjustmentBasis,cmd:V,cutoff:string){
  if(basis.closed||cmd.adjustmentDate>cutoff||basis.lastDate&&cmd.adjustmentDate<basis.lastDate)return workpaperConflict('Choose an open adjustment basis and a date within this cutoff on or after the last correction.');
  basis.lastDate=cmd.adjustmentDate;
  if(cmd.action===close){
    if(!basis.active.size)return workpaperConflict('There are no active corrections to close for reassessment.');
    basis.closed=true;return {key:null,kind:null,source:null,target:null,legs:[] as V[],amountCents:null,...adjustmentTotals(basis)};
  }
  const target=cmd.action===voidAction?basis.active.get(cmd.targetId):null;
  if(cmd.action===voidAction&&(!target||target.sha256!==cmd.targetSha256))return workpaperConflict('Choose an active adjustment on this exact classification which has not already been voided.');
  const key=target?.key??cmd.key,cost=basis.costs.get(key)??workpaperConflict('Select an original cost from this classification.');
  let legs:Bucket[];
  if(target){legs=target.legs.map((b:Bucket)=>({...b,amountCents:String(-BigInt(b.amountCents))}));}
  else{
    const original=BigInt(cost.source.amountCents),cents=BigInt(cmd.amountCents);
    if(!original||(original>0n)!==(cents>0n))return workpaperConflict('Use a correction amount in the direction of the signed original cost or credit.');
    const to=cmd.kind==='reverse'?'reversed':cmd.toDisposition;
    if(cmd.kind==='reclassify'){
      const rule=cost.applicableRules.find(r=>r.code===cmd.toRuleCode);
      if(rule?to!=='awaiting_evidence'&&rule.treatment!=='review_required'&&rule.treatment!==to:
        (cost.applicableRules.length>0||cmd.toRuleCode!==null||to!=='awaiting_evidence'))return workpaperConflict('The destination must be supported by the named rule in this policy edition.');
      if(cmd.fromDisposition===to&&cmd.fromRuleCode===cmd.toRuleCode)return workpaperConflict('Choose a different disposition or policy rule for a reclassification.');
    }
    legs=[{disposition:cmd.fromDisposition,ruleCode:cmd.fromRuleCode,amountCents:String(-cents)},{disposition:to,ruleCode:cmd.toRuleCode,amountCents:String(cents)}];
  }
  const original=BigInt(cost.source.amountCents);
  for(const leg of legs){
    const k=bucketKey(leg.disposition,leg.ruleCode),prior=cost.buckets.get(k),value=BigInt(prior?.amountCents??'0')+BigInt(leg.amountCents);
    if((original>0n&&(value<0n||value>original))||(original<0n&&(value>0n||value<original)))return workpaperConflict('The adjustment exceeds the signed amount still available in the named bucket.');
    cost.buckets.set(k,{disposition:leg.disposition,ruleCode:leg.ruleCode,amountCents:String(value)});
  }
  if(target)basis.active.delete(target.id);
  return {key,kind:target?.kind??cmd.kind,source:cost.source,target:target?pin(target):null,legs,amountCents:target?String(-BigInt(target.amountCents)):cmd.amountCents,...adjustmentTotals(basis)};
}
function reproduce(e:V):V{
  const h={action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,classificationRevision:e.classification.revision,classificationSha256:e.classification.sha256,
    adjustmentDate:e.adjustmentDate,reason:e.reason,evidence:e.evidence};
  if(e.action===close)return h;if(e.action===voidAction)return {...h,targetId:e.target.id,targetSha256:e.target.sha256};
  return {...h,key:e.key,kind:e.kind,amountCents:e.amountCents,fromDisposition:e.legs[0].disposition,fromRuleCode:e.legs[0].ruleCode,
    toDisposition:e.kind==='reverse'?null:e.legs[1].disposition,toRuleCode:e.legs[1].ruleCode};
}
export async function costAdjustmentHistory(c:PoolClient,job:V,cutoff:string,classes:ClassificationReceipt[],through?:number){
  const {rows}=await c.query('SELECT *,cutoff::text AS day FROM '+adjustmentTable+' WHERE job_id=$1 AND cutoff=$2 AND ($3::int IS NULL OR revision<=$3) ORDER BY revision',[job.id,cutoff,through??null]);
  const records:{event:V;classification:ClassificationReceipt;requestKey:string;requestSha256:string}[]=[],bases=new Map<number,AdjustmentBasis>();
  for(const r of rows){
    const e=r.event,cl=classes[r.classification_revision-1],prev=records.at(-1)?.event;
    if(!e||!cl||cl.event.sha256!==r.classification_sha256||e.id!==r.id||e.jobId!==job.id||r.job_id!==job.id||e.customerId!==job.customerId||r.customer_id!==job.customerId||
      e.branchId!==job.branchId||r.branch_id!==job.branchId||e.cutoff!==cutoff||r.day!==cutoff||e.actor!==r.actor||e.revision!==r.revision||e.revision!==(prev?.revision??0)+1||
      e.previousSha256!==r.previous_sha256||e.previousSha256!==(prev?.sha256??null)||e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256||
      proposalHash(e.classification)!==proposalHash(classPin(cl.event))||(e.evidence.versionId??null)!==r.document_version_id)return workpaperCorrupt();
    let basis=bases.get(cl.event.revision);if(!basis){basis=await adjustmentBasis(c,job,cl.event);bases.set(cl.event.revision,basis);}
    try{
      const cmd=adjustmentInput(reproduce(e)),made=applyCostAdjustment(basis,cmd,cutoff);
      if(proposalHash({jobId:job.id,cutoff,...cmd})!==r.request_sha256||proposalHash(made)!==proposalHash(Object.fromEntries(Object.keys(made).map(k=>[k,e[k]]))))return workpaperCorrupt();
    }catch{return workpaperCorrupt();}
    await verifyPrivateEvidence(c,job.id,e.evidence,false);const event={...e,sha256:r.event_sha256};if(e.action===adjust)basis.active.set(e.id,event);
    records.push({event,classification:cl,requestKey:r.request_key,requestSha256:r.request_sha256});
  }
  return {records,bases};
}
export async function assertCostClassReplaceable(c:PoolClient,job:V,cutoff:string,classes:ClassificationReceipt[]){
  const last=classes.at(-1);if(!last)return;
  if(!(await c.query('SELECT 1 FROM '+adjustmentTable+' WHERE job_id=$1 AND cutoff=$2 AND classification_revision=$3 LIMIT 1',[job.id,cutoff,last.event.revision])).rowCount)return;
  const {bases}=await costAdjustmentHistory(c,job,cutoff,classes),b=bases.get(last.event.revision);
  if(b?.active.size&&!b.closed)return workpaperConflict('Void outstanding corrections or close this adjustment basis with its disposition before reclassifying the source.');
}
