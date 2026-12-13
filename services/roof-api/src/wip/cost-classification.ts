import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,headPin,id,positive,sha,wording,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {printedCode,workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {costCategory,inventoryAccess,jobInventories,type InventoryReceipt} from './cost-inventory.js';
import {assertCostClassReplaceable} from './cost-adjustment-journal.js';
import {accountingCutoff,assignmentHistory} from './policy-assignments.js';
import {policyHistory} from './recognition-policies.js';
import {signedJobAccess} from './signed-job-base.js';

export const classTable='roof_ops.wip_cost_class_event';
type Assignments=Awaited<ReturnType<typeof assignmentHistory>>;
export const inventoryPin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256,apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/cost-inventories/'+e.cutoff+'/revisions/'+e.revision});
const states=['eligible','excluded','awaiting_evidence'];
const applies=(rule:V,source:V)=>rule.category==='all'||rule.category===costCategory(source.category);
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
const treatment=(v:V)=>{
  if(!states.includes(v.disposition))return bad('Choose an eligible, excluded or awaiting-evidence disposition.');
  return {disposition:v.disposition,ruleCode:v.ruleCode===null?null:printedCode(v.ruleCode),reason:wording(v.reason,500,'the basis for the classification')};
};
function input(p:V):V{
  exact(p,['action','expectedRevision','expectedSha256','inventoryRevision','inventorySha256','decisions','reason']);const head=headPin(p);
  const split=p.action==='split_costs';
  if(!split&&p.action!=='classify_costs'||!positive(p.inventoryRevision)||!sha(p.inventorySha256)||!Array.isArray(p.decisions)||!head.expectedRevision&&p.reason!==null)return bad('Choose the verified cost inventory and classify each selected original line.');
  const used=new Set<string>(),decisions=p.decisions.map((v:V)=>{
    exact(v,split?['key','portions']:['key','disposition','ruleCode','reason']);if(!sha(v.key)||used.has(v.key))return bad('Give each original cost line one classification.');used.add(v.key);
    if(!split)return {key:v.key,...treatment(v)};
    if(!Array.isArray(v.portions)||!v.portions.length)return bad('Enter the signed amount for each portion.');
    const portions=v.portions.map((part:V)=>{exact(part,['amountCents','disposition','ruleCode','reason']);
      if(typeof part.amountCents!=='string'||!/^(0|-?[1-9]\d{0,18})$/.test(part.amountCents))return bad('Use signed whole cents for each cost portion.');
      return {amountCents:part.amountCents,...treatment(part)};
    });
    return {key:v.key,portions};
  }).sort((a:V,b:V)=>compare(a.key,b.key));
  if(split&&!decisions.some((v:V)=>new Set(v.portions.map((p:V)=>p.disposition)).size>1))return bad('Identify at least one original cost with more than one disposition.');
  return {action:p.action,...head,inventoryRevision:p.inventoryRevision,inventorySha256:p.inventorySha256,decisions,reason:head.expectedRevision?wording(p.reason,500,'the reason for the newly reviewed classifications'):null};
}
function classifiedPortion(d:V,relevant:V[],amountCents:string){
  const rule=relevant.find(r=>r.code===d.ruleCode)??null;
  if(rule?d.disposition!=='awaiting_evidence'&&rule.treatment!=='review_required'&&rule.treatment!==d.disposition:
    (relevant.length>0||d.ruleCode!==null||d.disposition!=='awaiting_evidence'))return workpaperConflict('Select an applicable policy rule and supported disposition, or identify missing policy evidence.');
  return {disposition:d.disposition,ruleCode:d.ruleCode,rule,reason:d.reason,amountCents};
}
function dispositions(inventory:V,rules:V[],decisions:V[]){
  const byKey=new Map(decisions.map(d=>[d.key,d]));if(inventory.items.length!==byKey.size)return workpaperConflict('Each selected original line needs one disposition before saving.');
  const items:V[]=[],buckets={eligible:0n,excluded:0n,awaiting_evidence:0n};
  for(const group of inventory.items){
    const d=byKey.get(group.key);if(!d)return workpaperConflict('Classify every selected cost before saving.');
    const amountCents=group.source.amountCents,amount=BigInt(amountCents),relevant=rules.filter(r=>applies(r,group.source)),parts:V[]=d.portions??[{...d,amountCents}];
    let allocated=0n;const portions=parts.map(part=>{
      const cents=BigInt(part.amountCents);
      if(amount>0n&&cents<=0n||amount<0n&&cents>=0n||amount===0n&&(parts.length!==1||cents!==0n))return workpaperConflict('Every portion must have the same direction as its original cost or credit.');
      const result=classifiedPortion(part,relevant,part.amountCents);buckets[result.disposition as keyof typeof buckets]+=cents;allocated+=cents;return result;
    });
    if(allocated!==amount)return workpaperConflict('The portions must add back to the signed original cost line, to the cent.');
    items.push({key:group.key,source:group.source,...(portions.length===1?portions[0]:{amountCents,disposition:'split',ruleCode:null,rule:null,reason:null,portions})});
  }
  const sourceCents=inventory.totalCents;if(buckets.eligible+buckets.excluded+buckets.awaiting_evidence!==BigInt(sourceCents))return workpaperCorrupt();
  return {items,totals:{sourceCents,eligibleCents:String(buckets.eligible),excludedCents:String(buckets.excluded),awaitingEvidenceCents:String(buckets.awaiting_evidence)}};
}
export function retainedDecisions(event:V){
  return event.items.map((v:V)=>{
    if(event.action!=='split_costs')return {key:v.key,disposition:v.disposition,ruleCode:v.ruleCode,reason:v.reason};
    return {key:v.key,portions:(v.portions??[v]).map((p:V)=>({amountCents:p.amountCents,disposition:p.disposition,ruleCode:p.ruleCode,reason:p.reason}))};
  });
}
export async function inventoryPolicy(c:PoolClient,job:V,assignments:Assignments,inventory:V){
  const a=assignments[inventory.assignment.revision-1]?.event;
  if(!a||a.sha256!==inventory.assignment.sha256)return workpaperCorrupt();const pin=a.policy;
  const p=(await policyHistory(c,job.branchId,pin.policyId,pin.revision)).at(-1)?.event;
  if(!p||p.sha256!==pin.sha256)return workpaperCorrupt();return {pin,rules:p.data.rules as V[]};
}
export type ClassificationReceipt={event:V;inventory:InventoryReceipt;requestKey:string;requestSha256:string};
export async function classificationHistory(c:PoolClient,job:V,cutoff:string,assignments:Assignments,inventories:InventoryReceipt[],through?:number){
  const {rows}=await c.query('SELECT *,cutoff::text AS day FROM '+classTable+' WHERE job_id=$1 AND cutoff=$2 AND ($3::int IS NULL OR revision<=$3) ORDER BY revision',[job.id,cutoff,through??null]);
  const out:ClassificationReceipt[]=[],policies=new Map<string,Awaited<ReturnType<typeof inventoryPolicy>>>();
  for(const r of rows){
    const e=r.event,i=inventories[r.inventory_revision-1],prev=out.at(-1)?.event;
    if(!e||!i||i.event.sha256!==r.inventory_sha256||e.id!==r.id||e.jobId!==job.id||r.job_id!==job.id||e.branchId!==job.branchId||r.branch_id!==job.branchId||
      e.customerId!==job.customerId||r.customer_id!==job.customerId||e.cutoff!==cutoff||r.day!==cutoff||e.actor!==r.actor||e.revision!==r.revision||e.revision!==(prev?.revision??0)+1||
      e.previousSha256!==r.previous_sha256||e.previousSha256!==(prev?.sha256??null)||proposalHash(e)!==r.event_sha256||e.financialEffect!=='none'||
      proposalHash(e.inventory)!==proposalHash(inventoryPin(i.event)))return workpaperCorrupt();
    let p=policies.get(i.event.assignment.sha256);if(!p){p=await inventoryPolicy(c,job,assignments,i.event);policies.set(i.event.assignment.sha256,p);}
    try{
      const cmd=input({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,inventoryRevision:i.event.revision,inventorySha256:i.event.sha256,
        decisions:retainedDecisions(e),reason:e.reason});
      const data=dispositions(i.event,p.rules,cmd.decisions);
      if(proposalHash({jobId:job.id,cutoff,...cmd})!==r.request_sha256||proposalHash(p.pin)!==proposalHash(e.policy)||proposalHash(data)!==proposalHash({items:e.items,totals:e.totals}))return workpaperCorrupt();
    }catch{return workpaperCorrupt();}
    out.push({event:{...e,sha256:r.event_sha256},inventory:i,requestKey:r.request_key,requestSha256:r.request_sha256});
  }
  return out;
}
export function classAccess(now:RequestContext,r:ClassificationReceipt){
  const i=inventoryAccess(now,r.inventory),e=r.event;return {visible:i.visible,summary:i.summary?{id:e.id,revision:e.revision,sha256:e.sha256,totals:e.totals}:null};
}
export function registerCostClassifications(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const K='/v1/jobs/:jobId/wip-workpaper/cost-classifications/:cutoff',opts={preHandler:guard};
  for(const suffix of ['','/revisions/:revision'])app.get(K+suffix,opts,async(req,reply)=>{
    const ctx=context(req),p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff);exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      const {assignments,records}=await jobInventories(c,job,cutoff),rev=p.revision===undefined?undefined:workpaperRevision(p.revision);
      const h=await classificationHistory(c,job,cutoff,assignments,records,rev),last=h.at(-1),v=last?classAccess(now,last):null;
      if(rev!==undefined){if(last?.event.revision!==rev)return workpaperMissing();return v!.visible?{event:last.event}:{event:null,restricted:true,summary:v!.summary};}
      const a=assignments.at(-1)?.event,i=records.at(-1),current=!!i&&!!a&&i.event.assignment.sha256===a.sha256,ready=current&&inventoryAccess(now,i!).visible;
      const policy=ready?await inventoryPolicy(c,job,assignments,i!.event):null,rules=policy?.rules??[];
      return {jobId,cutoff,revision:last?.event.revision??0,sha256:last?.event.sha256??null,latest:v?.visible?last!.event:null,latestRestricted:!!last&&!v?.visible,latestSummary:v?.summary??null,
        inventory:ready?inventoryPin(i!.event):null,policy:policy?.pin??null,rules,rows:ready?i!.event.items.map((g:V)=>({key:g.key,source:g.source,applicableRules:rules.filter(r=>applies(r,g.source)).map(r=>r.code)})):[],
        sourceCurrent:!!last&&current&&last.event.inventory.sha256===i!.event.sha256,canSave:ready&&(!last||!!v?.visible)&&job.state!=='archived'&&now.grants.includes('finance:write'),financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(K,{...opts,bodyLimit:8*1024*1024},async(req,reply)=>{
    const ctx=context(req),p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),key=requestKey(req),cmd=input(req.body as V),hash=proposalHash({jobId,cutoff,...cmd});exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);for(const g of ['finance:read','finance:write'])requireGrant(now,g,job.branchId);
      const {assignments,records}=await jobInventories(c,job,cutoff),i=records.at(-1),a=assignments.at(-1)?.event,h=await classificationHistory(c,job,cutoff,assignments,records),prior=h.at(-1);
      const used=(await c.query('SELECT id,request_sha256 FROM '+classTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(used){
        if(used.request_sha256!==hash)return workpaperConflict('This key belongs to another cost classification.');
        const r=h.find(v=>v.event.id===used.id)??workpaperCorrupt(),v=classAccess(now,r);return v.visible?{event:r.event,replayed:true}:{event:null,restricted:true,summary:v.summary,replayed:true};
      }
      if(job.state==='archived'||cmd.expectedRevision!==(prior?.event.revision??0)||cmd.expectedSha256!==(prior?.event.sha256??null)||!i||!a||i.event.revision!==cmd.inventoryRevision||
        i.event.sha256!==cmd.inventorySha256||i.event.assignment.sha256!==a.sha256)return workpaperConflict('Refresh the current assigned policy, cost inventory and classification before saving.');
      if(!inventoryAccess(now,i).visible||prior&&!classAccess(now,prior).visible)return workpaperConflict('Access to the selected costs and their protected evidence is required.');
      await assertCostClassReplaceable(c,job,cutoff,h);
      const policy=await inventoryPolicy(c,job,assignments,i.event),data=dispositions(i.event,policy.rules,cmd.decisions);
      if(prior?.event.inventory.sha256===i.event.sha256&&proposalHash(prior!.event.items)===proposalHash(data.items))return workpaperConflict('Change the classifications or their source inventory for a new edition.');
      const e={id:randomUUID(),jobId,branchId:job.branchId,customerId:job.customerId,cutoff,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,actor:now.subject,
        createdAt:new Date().toISOString(),action:cmd.action,inventory:inventoryPin(i.event),policy:policy.pin,...data,reason:cmd.reason,financialEffect:'none'},sha256=proposalHash(e);
      await c.query('INSERT INTO '+classTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,cutoff,id,revision,previous_revision,previous_sha256,actor,inventory_revision,inventory_sha256,event,event_sha256,request_key,request_sha256) '+
        'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)',[now.tenantId,now.entityId,job.branchId,jobId,job.customerId,cutoff,e.id,e.revision,prior?.event.revision??null,
          e.previousSha256,now.subject,i.event.revision,i.event.sha256,e,sha256,key,hash]);return {event:{...e,sha256},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
