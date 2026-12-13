import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,evidence,headPin,id,positive,sha,verifyPrivateEvidence,wording,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {payeeKey,sourceDay} from '../claim-collections/mortgage-endorsements.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {classAccess,classificationHistory,inventoryPin,inventoryPolicy} from './cost-classification.js';
import {costCategory,inventoryAccess,jobInventories,type InventoryReceipt} from './cost-inventory.js';
import {accountingCutoff} from './policy-assignments.js';
import {signedJobAccess} from './signed-job-base.js';

export const materialCostTable='roof_ops.wip_material_cost_event';
const store='store_material',install='install_material',reverse='reverse_material',reconcile='reconcile_material_source';
const isMaterial=(s:V)=>costCategory(s.category)==='materials'&&BigInt(s.amountCents)>0n;
const pin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256});
const keyOf=(value:unknown):string=>sha(value)?value as string:bad('Choose a valid original material cost line.');
const digest=(jobId:string,key:string,cutoff:string,cmd:V)=>proposalHash({jobId,key,cutoff,...cmd});
function parse(p:V):V{
  const keys=['action','expectedRevision','expectedSha256','inventoryRevision','inventorySha256','sourceSha256','movementDate','reason','evidence'];
  const moving=[store,install].includes(p.action);
  exact(p,[...keys,...(moving?['location','amountCents']:p.action===reverse?['targetId','targetSha256']:[])]);
  if(!moving&&![reverse,reconcile].includes(p.action)||!positive(p.inventoryRevision)||!sha(p.inventorySha256)||!sha(p.sourceSha256))return bad('Choose a supported material action and exact inventory cost.');
  let amounts:V={};
  if(moving){
    if(typeof p.amountCents!=='string'||!/^[1-9]\d{0,18}$/.test(p.amountCents))return bad('Enter a positive cost in whole cents for the materials moved.');
    amounts={amountCents:p.amountCents,location:wording(p.location,160,'the actual storage location')};
  }
  if(p.action===reverse){if(!sha(p.targetSha256))return bad('Choose the original movement and its checksum.');amounts={targetId:id(p.targetId),targetSha256:p.targetSha256};}
  return {action:p.action,...headPin(p),inventoryRevision:p.inventoryRevision,inventorySha256:p.inventorySha256,sourceSha256:p.sourceSha256,movementDate:sourceDay(p.movementDate),
    ...amounts,reason:wording(p.reason,500,'the source or reason for the recorded movement'),evidence:evidence(p.evidence)};
}
function initial(cents:string){return {sourceCents:cents,storedCents:'0',installedFromStorageCents:'0',untrackedCents:cents,locations:[] as V[]};}
function apply(h:V[],source:V,cmd:V):V{
  const prev=h.at(-1),position=prev?.position??initial(source.amountCents);
  if(prev&&cmd.movementDate<prev.movementDate)return workpaperConflict('Use a movement date on or after the last dated observation.');
  const previousBasis=prev?.trackingSourceSha256??source.sha256,changed=previousBasis!==source.sha256;
  if(cmd.action===reconcile?(!prev||!changed):changed&&cmd.action!==reverse)return workpaperConflict('Reconcile the changed original cost before moving additional materials.');
  let action=cmd.action,amount=BigInt(cmd.amountCents??'0'),location=cmd.location??null,target=null;
  if(action===reverse){
    const original=h.find(e=>e.id===cmd.targetId&&e.sha256===cmd.targetSha256);
    if(!original||![store,install].includes(original.action)||h.some(e=>e.target?.id===original.id))return workpaperConflict('Choose an unreversed storage or installation movement on this original cost.');
    target=pin(original);action=original.action;location=original.location;amount=-BigInt(original.amountCents);
  }
  const locations=new Map<string,{location:string;storedCents:string}>(position.locations.map((l:V)=>[payeeKey(l.location),{location:l.location,storedCents:l.storedCents}]));
  let stored=BigInt(position.storedCents),installed=BigInt(position.installedFromStorageCents);
  if(action===store||action===install){
    const k=payeeKey(location),old=locations.get(k),change=action===store?amount:-amount,remaining=BigInt(old?.storedCents??'0')+change;
    if(remaining<0n)return workpaperConflict('The movement exceeds the documented cost held at that storage location.');
    location=old?.location??location;if(remaining===0n)locations.delete(k);else locations.set(k,{location,storedCents:String(remaining)});
    stored+=change;if(action===install)installed+=amount;
  }
  // A correction can reduce a cost below previously recorded movements. Reverse the
  // mistaken movement against its original basis before independently reconciling the new cost.
  const retainedBasis=changed&&cmd.action===reverse,sourceCents=retainedBasis?position.sourceCents:source.amountCents;
  const untracked=BigInt(sourceCents)-stored-installed;
  if(untracked<0n||stored<0n||installed<0n)return workpaperConflict('The movement exceeds the supported original cost or reverses material already consumed.');
  return {location,amountCents:String(amount<0n?-amount:amount),target,trackingSourceSha256:retainedBasis?previousBasis:source.sha256,position:{sourceCents,storedCents:String(stored),installedFromStorageCents:String(installed),
    untrackedCents:String(untracked),locations:[...locations.values()].sort((a,b)=>payeeKey(a.location)<payeeKey(b.location)?-1:1)}};
}
type Contexts=Map<string,Awaited<ReturnType<typeof jobInventories>>>;
type Movement={event:V;inventory:InventoryReceipt;requestKey:string;requestSha256:string};
const visible=(ctx:RequestContext,r:Movement)=>inventoryAccess(ctx,r.inventory).visible&&(r.event.evidence.kind!=='job_document'||ctx.grants.includes('documents:read'));
async function checkedHistory(c:PoolClient,job:V,key:string,contexts:Contexts,through?:number){
  const {rows}=await c.query('SELECT *,cutoff::text AS day,movement_date::text AS moved FROM '+materialCostTable+' WHERE job_id=$1 AND economic_key=$2 AND ($3::int IS NULL OR revision<=$3) ORDER BY revision',[job.id,key,through??null]);
  const out:Movement[]=[],events:V[]=[];
  for(const r of rows){
    let context=contexts.get(r.day);if(!context){context=await jobInventories(c,job,r.day);contexts.set(r.day,context);}
    const e=r.event,i=context.records[r.inventory_revision-1],a=i&&context.assignments[i.event.assignment.revision-1]?.event,g=i?.event.items.find((v:V)=>v.key===key),prev=events.at(-1);
    if(!e||!i||!a||!g||!isMaterial(g.source)||e.id!==r.id||e.key!==key||r.economic_key!==key||e.jobId!==job.id||r.job_id!==job.id||e.customerId!==job.customerId||r.customer_id!==job.customerId||
      e.branchId!==job.branchId||r.branch_id!==job.branchId||e.cutoff!==r.day||e.movementDate!==r.moved||e.movementDate>e.cutoff||e.actor!==r.actor||e.revision!==r.revision||e.revision!==(prev?.revision??0)+1||
      e.previousSha256!==r.previous_sha256||e.previousSha256!==(prev?.sha256??null)||e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256||i.event.sha256!==r.inventory_sha256||
      proposalHash(e.inventory)!==proposalHash(inventoryPin(i.event))||proposalHash(e.source)!==proposalHash(g.source)||proposalHash(e.policy)!==proposalHash(a.policy)||(e.evidence.versionId??null)!==r.document_version_id)return workpaperCorrupt();
    try{
      const cmd=parse({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,inventoryRevision:i.event.revision,inventorySha256:i.event.sha256,sourceSha256:g.source.sha256,
        movementDate:e.movementDate,reason:e.reason,evidence:e.evidence,...(e.action===reverse?{targetId:e.target.id,targetSha256:e.target.sha256}:e.action===reconcile?{}:{location:e.enteredLocation,amountCents:e.amountCents})});
      const made=apply(events,g.source,cmd);
      if(digest(job.id,key,e.cutoff,cmd)!==r.request_sha256||proposalHash(made)!==proposalHash({location:e.location,amountCents:e.amountCents,target:e.target,trackingSourceSha256:e.trackingSourceSha256,position:e.position}))return workpaperCorrupt();
    }catch{return workpaperCorrupt();}
    await verifyPrivateEvidence(c,job.id,e.evidence,false);const event={...e,sha256:r.event_sha256};out.push({event,inventory:i,requestKey:r.request_key,requestSha256:r.request_sha256});events.push(event);
  }
  return out;
}
export async function materialPreservation(c:PoolClient,now:RequestContext,job:V){
  const {rows}=await c.query('SELECT economic_key FROM '+materialCostTable+' WHERE job_id=$1 AND revision=1 ORDER BY economic_key',[job.id]),out:V[]=[],contexts:Contexts=new Map();
  for(const row of rows){let denied=false;for(const r of await checkedHistory(c,job,row.economic_key,contexts)){
    denied||=!visible(now,r);out.push(denied?{id:r.event.id,jobId:job.id,revision:r.event.revision,sha256:r.event.sha256,restricted:true}:{event:r.event,requestKey:r.requestKey,requestSha256:r.requestSha256});
  }}return out;
}
export function registerMaterialCosts(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const M='/v1/jobs/:jobId/wip-workpaper/cost-inventories/:cutoff/materials',opts={preHandler:guard};
  for(const suffix of ['','/:key','/:key/revisions/:revision'])app.get(M+suffix,opts,async(req,reply)=>{
    const ctx=context(req),p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff);exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      const at=await jobInventories(c,job,cutoff),contexts:Contexts=new Map([[cutoff,at]]),i=at.records.at(-1),a=at.assignments.at(-1)?.event,key=p.key===undefined?null:keyOf(p.key);
      if(p.revision!==undefined){
        const rev=workpaperRevision(p.revision),history=await checkedHistory(c,job,key!,contexts,rev),r=history.at(-1);
        if(!r||r.event.revision!==rev||r.event.movementDate>cutoff)return workpaperMissing();
        if(!history.every(v=>visible(now,v)))return {event:null,restricted:true};return {event:r.event};
      }
      const ready=!!i&&i.event.assignment.sha256===a?.sha256&&inventoryAccess(now,i).visible;
      const policy=ready?await inventoryPolicy(c,job,at.assignments,i!.event):null;
      const lastClass=ready?(await classificationHistory(c,job,cutoff,at.assignments,at.records)).at(-1):null;
      const classification=lastClass&&lastClass.event.inventory.sha256===i!.event.sha256&&classAccess(now,lastClass).visible?lastClass.event:null;
      const classificationPath=classification?'/v1/jobs/'+jobId+'/wip-workpaper/cost-classifications/'+cutoff+'/revisions/'+classification.revision:null;
      const items=ready?i!.event.items.filter((g:V)=>isMaterial(g.source)).map((g:V)=>({key:g.key,source:g.source,applicableRules:policy!.rules.filter(r=>r.category==='all'||r.category==='materials'),
        classification:classification?.items.find((v:V)=>v.key===g.key)??null,classificationPath})):[],base={inventory:ready?inventoryPin(i!.event):null,policy:policy?.pin??null,financialEffect:'none'};
      if(!key)return {...base,items};
      const item=items.find((v:V)=>v.key===key)??workpaperMissing(),history=await checkedHistory(c,job,key,contexts),selected=history.filter(v=>v.event.movementDate<=cutoff),last=selected.at(-1)?.event;
      const historyRestricted=selected.some(r=>!visible(now,r)),laterMovements=selected.length<history.length,position=last?.position??initial(item.source.amountCents);
      return {...base,...item,revision:last?.revision??0,sha256:last?.sha256??null,position:historyRestricted?null:position,lastSourceSha256:historyRestricted?null:last?.trackingSourceSha256??null,
        sourceCurrent:!last||last.trackingSourceSha256===item.source.sha256,history:historyRestricted?[]:selected.map(r=>r.event),historyRestricted,laterMovements,
        canRecord:!laterMovements&&!historyRestricted&&job.state!=='archived'&&now.grants.includes('finance:write')};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(M+'/:key',opts,async(req,reply)=>{
    const ctx=context(req),p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),key=keyOf(p.key),request=requestKey(req),cmd=parse(req.body as V),hash=digest(jobId,key,cutoff,cmd);exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);for(const g of ['finance:read','finance:write'])requireGrant(now,g,job.branchId);
      const at=await jobInventories(c,job,cutoff),i=at.records.at(-1),a=at.assignments.at(-1)?.event,history=await checkedHistory(c,job,key,new Map([[cutoff,at]])),events=history.map(r=>r.event),prev=events.at(-1);
      const used=(await c.query('SELECT id,request_sha256 FROM '+materialCostTable+' WHERE actor=$1 AND request_key=$2',[now.subject,request])).rows[0];
      if(used){
        if(used.request_sha256!==hash)return workpaperConflict('This key belongs to another material movement.');
        const ix=history.findIndex(r=>r.event.id===used.id);if(ix<0)return workpaperCorrupt();return history.slice(0,ix+1).every(r=>visible(now,r))?{event:history[ix]!.event,replayed:true}:{event:null,restricted:true,replayed:true};
      }
      if(job.state==='archived'||!i||!a||i.event.assignment.sha256!==a.sha256||i.event.revision!==cmd.inventoryRevision||i.event.sha256!==cmd.inventorySha256||
        cmd.expectedRevision!==(prev?.revision??0)||cmd.expectedSha256!==(prev?.sha256??null)||cmd.movementDate>cutoff)return workpaperConflict('Refresh the current material cost and use a documented movement date within this cutoff.');
      if(!inventoryAccess(now,i).visible||history.some(r=>!visible(now,r)))return workpaperConflict('Access to the selected inventory and prior movement evidence is required.');
      const g=i.event.items.find((v:V)=>v.key===key);if(!g||!isMaterial(g.source)||cmd.sourceSha256!==g.source.sha256)return workpaperConflict('Select the positive original material cost in this inventory.');
      if(cmd.evidence.kind==='job_document')requireGrant(now,'documents:read',job.branchId);await verifyPrivateEvidence(c,jobId,cmd.evidence,true);
      const change=apply(events,g.source,cmd),e={id:randomUUID(),jobId,branchId:job.branchId,customerId:job.customerId,cutoff,key,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,actor:now.subject,
        createdAt:new Date().toISOString(),action:cmd.action,source:g.source,inventory:inventoryPin(i.event),policy:a.policy,movementDate:cmd.movementDate,enteredLocation:cmd.location??null,
        reason:cmd.reason,evidence:cmd.evidence,...change,financialEffect:'none'},sha256=proposalHash(e);
      await c.query('INSERT INTO '+materialCostTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,economic_key,cutoff,movement_date,id,revision,previous_revision,previous_sha256,actor,document_version_id,inventory_revision,inventory_sha256,event,event_sha256,request_key,request_sha256) '+
        'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)',[now.tenantId,now.entityId,job.branchId,jobId,job.customerId,key,cutoff,e.movementDate,e.id,e.revision,prev?.revision??null,e.previousSha256,
          now.subject,cmd.evidence.versionId??null,i.event.revision,i.event.sha256,e,sha256,request,hash]);return {event:{...e,sha256},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
