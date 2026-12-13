import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,headPin,id,positive,sha,wording,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {pageLimit} from '../claim-collections/collection-job-journal.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {factVisibility,workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {nativeWipCosts,canReadNativeWipCosts,historicalNativeWipCostProof} from './native-cost-sources.js';
import {externalCostRows,externalCostRow,observedCostHistory} from './observed-costs.js';
import {accountingCutoff,assignmentHistory,jobWorkpaperMaps} from './policy-assignments.js';
import {bridgePin} from './price-bridge.js';
import {signedJobAccess} from './signed-job-base.js';

export const inventoryTable='roof_ops.wip_cost_selection_event';
export const costCategory=(k:string)=>k==='material'?'materials':k;
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
const descriptor=(s:V)=>JSON.stringify([s.sourceKind,s.sourceSystem??'',s.accountReference??'',s.sourceId,s.lineReference,s.sha256]);
export function groupCosts(sources:V[]){
  const byEconomic=new Map<string,V[]>();
  for(const row of sources){const group=byEconomic.get(row.economicKey)??[];group.push(row);byEconomic.set(row.economicKey,group);}
  const groups:V[]=[];
  for(const [key,rows] of byEconomic){
    const reports=rows.sort((a,b)=>compare(descriptor(a),descriptor(b)));
    const terms=new Set(reports.map(r=>JSON.stringify([r.amountCents,costCategory(r.category),r.accountingDate])));
    const usable=terms.size===1&&new Set(reports.map(r=>r.sha256)).size===reports.length;
    groups.push({key,status:usable?'available':'conflict',source:usable?reports[0]!:null,reports,
      reason:usable?null:'These reports refer to the same original line with inconsistent dated costs. Review and correct the source evidence before selecting it.'});
  }
  return groups.sort((a,b)=>compare(a.key,b.key));
}
export async function inventoryCandidates(c:PoolClient,now:RequestContext,job:V,cutoff:string){
  const native=await nativeWipCosts(c,now,job,cutoff),external=await externalCostRows(c,now,job,cutoff);
  return {items:groupCosts([...external,...native.items]),scope:{native:native.scope,external:now.grants.includes('documents:read')?'available':'restricted'}};
}
function parse(p:V):V{
  exact(p,['action','expectedRevision','expectedSha256','assignmentRevision','assignmentSha256','selections','reason']);const head=headPin(p);
  if(p.action!=='select_costs'||!positive(p.assignmentRevision)||!sha(p.assignmentSha256)||!Array.isArray(p.selections)||!head.expectedRevision&&p.reason!==null)return bad('Select a contract assignment and its dated cost sources.');
  const used=new Set<string>(),selections=p.selections.map((v:V)=>{exact(v,['key','sourceSha256']);
    if(!sha(v.key)||!sha(v.sourceSha256)||used.has(v.key))return bad('Select each distinct original cost line once.');used.add(v.key);return {key:v.key,sourceSha256:v.sourceSha256};}).sort((a:V,b:V)=>compare(a.key,b.key));
  return {action:p.action,...head,assignmentRevision:p.assignmentRevision,assignmentSha256:p.assignmentSha256,selections,reason:head.expectedRevision?wording(p.reason,500,'the reason for changing the inventory'):null};
}
const total=(items:V[])=>String(items.reduce((sum,v)=>sum+BigInt(v.source.amountCents),0n));
export type InventoryReceipt={event:V;base:V;privateCost:boolean;hasNative:boolean;requestKey:string;requestSha256:string};
export async function inventoryHistory(c:PoolClient,job:V,cutoff:string,assignments:Awaited<ReturnType<typeof assignmentHistory>>,through?:number){
  const {rows}=await c.query('SELECT *,cutoff::text AS day FROM '+inventoryTable+' WHERE job_id=$1 AND cutoff=$2 AND ($3::int IS NULL OR revision<=$3) ORDER BY revision',[job.id,cutoff,through??null]);
  const out:InventoryReceipt[]=[],proofs=new Map<string,{source:V;privateProof:boolean}>();
  for(const r of rows){
    const e=r.event,a=assignments[r.assignment_revision-1],prev=out.at(-1)?.event;
    if(!e||!a||e.id!==r.id||e.jobId!==job.id||r.job_id!==job.id||e.customerId!==job.customerId||r.customer_id!==job.customerId||e.branchId!==job.branchId||r.branch_id!==job.branchId||
      e.actor!==r.actor||e.cutoff!==cutoff||r.day!==cutoff||e.revision!==r.revision||e.revision!==(prev?.revision??0)+1||e.previousSha256!==r.previous_sha256||
      e.previousSha256!==(prev?.sha256??null)||e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256||a.event.sha256!==r.assignment_sha256||
      proposalHash(e.assignment)!==proposalHash(bridgePin(a.event))||!Array.isArray(e.items))return workpaperCorrupt();
    const all:V[]=[];let hasNative=false,privateCost=false;
    for(const item of e.items)for(const source of item.reports){
      let checked=proofs.get(source.sha256);
      if(!checked){
        if(source.sourceKind==='native_cost'){checked=await historicalNativeWipCostProof(c,job,source);}
        else{
          if(source.sourceKind!=='external_cost')return workpaperCorrupt();const version=(await observedCostHistory(c,job,source.sourceId,source.revision)).at(-1)?.event;
          if(version?.status!=='verified'||version.sha256!==source.sha256)return workpaperCorrupt();checked={source:externalCostRow(version),privateProof:version.data.evidence.kind==='job_document'};
        }
        proofs.set(source.sha256,checked);
      }
      if(proposalHash(source)!==proposalHash(checked.source)||source.accountingDate>cutoff||source.jobId!==job.id)return workpaperCorrupt();
      hasNative||=source.sourceKind==='native_cost';privateCost||=checked.privateProof;all.push(checked.source);
    }
    const grouped=groupCosts(all);if(grouped.some(g=>g.status!=='available')||proposalHash(grouped)!==proposalHash(e.items)||total(grouped)!==e.totalCents)return workpaperCorrupt();
    const cmd=parse({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,assignmentRevision:a.event.revision,assignmentSha256:a.event.sha256,
      selections:grouped.map(g=>({key:g.key,sourceSha256:g.source.sha256})),reason:e.reason});
    if(proposalHash({jobId:job.id,cutoff,...cmd})!==r.request_sha256)return workpaperCorrupt();
    out.push({event:{...e,sha256:r.event_sha256},base:a.source,hasNative,privateCost,requestKey:r.request_key,requestSha256:r.request_sha256});
  }
  return out;
}
export function inventoryAccess(now:RequestContext,r:InventoryReceipt){
  const base=factVisibility(now,r.base),e=r.event,visible=base&&(!r.hasNative||canReadNativeWipCosts(now))&&(!r.privateCost||now.grants.includes('documents:read'));
  return {visible,summary:base?{id:e.id,revision:e.revision,sha256:e.sha256,totalCents:e.totalCents}:null};
}
export async function jobInventories(c:PoolClient,job:V,cutoff:string,through?:number){
  const {maps}=await jobWorkpaperMaps(c,job.id),assignments=await assignmentHistory(c,job,cutoff,maps);
  return {assignments,records:await inventoryHistory(c,job,cutoff,assignments,through)};
}
export function registerCostInventories(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const W='/v1/jobs/:jobId/wip-workpaper/cost-inventories/:cutoff',opts={preHandler:guard};
  for(const suffix of ['','/candidates','/revisions/:revision'])app.get(W+suffix,opts,async(req,reply)=>{
    const ctx=context(req),p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),q=req.query as V;exact(q,suffix==='/candidates'?['afterKey','limit']:[],[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      if(suffix==='/candidates'){
        const after=q.afterKey;if(after!==undefined&&!sha(after))return bad('Use the next available cost line cursor.');const limit=pageLimit(q.limit);
        const pool=await inventoryCandidates(c,now,job,cutoff),next=pool.items.filter(i=>after===undefined||i.key>after);
        const items=next.slice(0,limit);return {items,nextAfterKey:next.length>limit?items.at(-1)!.key:null,scope:pool.scope,financialEffect:'none'};
      }
      const revision=p.revision===undefined?undefined:workpaperRevision(p.revision),{records,assignments}=await jobInventories(c,job,cutoff,revision),last=records.at(-1),a=assignments.at(-1),v=last?inventoryAccess(now,last):null;
      if(revision!==undefined){if(last?.event.revision!==revision)return workpaperMissing();return v!.visible?{event:last.event}:{event:null,restricted:true,summary:v!.summary};}
      const authorized=a&&factVisibility(now,a.source);
      return {jobId,cutoff,assignment:authorized?bridgePin(a.event):null,revision:last?.event.revision??0,sha256:last?.event.sha256??null,latest:v?.visible?last!.event:null,
        latestRestricted:!!last&&!v?.visible,latestSummary:v?.summary??null,canSave:!!authorized&&(!last||!!v?.visible)&&job.state!=='archived'&&now.grants.includes('finance:write'),financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(W,{...opts,bodyLimit:8*1024*1024},async(req,reply)=>{
    const ctx=context(req),p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),cmd=parse(req.body as V),key=requestKey(req),hash=proposalHash({jobId,cutoff,...cmd});exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);for(const g of ['finance:read','finance:write'])requireGrant(now,g,job.branchId);
      const {records,assignments}=await jobInventories(c,job,cutoff),prev=records.at(-1),a=assignments.at(-1);
      const used=(await c.query('SELECT id,request_sha256 FROM '+inventoryTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(used){
        if(used.request_sha256!==hash)return workpaperConflict('This key belongs to a different cost selection.');
        const r=records.find(v=>v.event.id===used.id)??workpaperCorrupt(),v=inventoryAccess(now,r);return v.visible?{event:r.event,replayed:true}:{event:null,restricted:true,summary:v.summary,replayed:true};
      }
      if(job.state==='archived'||cmd.expectedRevision!==(prev?.event.revision??0)||cmd.expectedSha256!==(prev?.event.sha256??null)||!a||a.event.revision!==cmd.assignmentRevision||a.event.sha256!==cmd.assignmentSha256)
        return workpaperConflict('Refresh the cutoff assignment and current inventory.');
      if(!factVisibility(now,a.source))requireGrant(now,'documents:read',job.branchId);
      if(prev&&!inventoryAccess(now,prev).visible)return workpaperConflict('This inventory requires access to the retained cost evidence.');
      const pool=await inventoryCandidates(c,now,job,cutoff),byKey=new Map(pool.items.map(i=>[i.key,i]));
      const items:V[]=cmd.selections.map((s:V)=>{const g=byKey.get(s.key);if(!g||g.status!=='available'||g.source.sha256!==s.sourceSha256)return workpaperConflict('Refresh the available cost records and resolve or remove changed lines.');return g;});
      if(prev?.event.assignment.sha256===a.event.sha256&&proposalHash(prev!.event.items)===proposalHash(items))return workpaperConflict('Change the selected cost evidence or its assigned basis before saving another edition.');
      const e={id:randomUUID(),jobId,branchId:job.branchId,customerId:job.customerId,cutoff,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,actor:now.subject,
        createdAt:new Date().toISOString(),action:cmd.action,assignment:bridgePin(a.event),items,totalCents:total(items),reason:cmd.reason,financialEffect:'none'},sha256=proposalHash(e);
      await c.query('INSERT INTO '+inventoryTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,cutoff,id,revision,previous_revision,previous_sha256,actor,assignment_revision,assignment_sha256,event,event_sha256,request_key,request_sha256) '+
        'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)',[now.tenantId,now.entityId,job.branchId,jobId,job.customerId,cutoff,e.id,e.revision,prev?.event.revision??null,
          e.previousSha256,now.subject,a.event.revision,a.event.sha256,e,sha256,key,hash]);return {event:{...e,sha256},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
