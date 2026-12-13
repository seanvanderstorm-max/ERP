import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,evidence,headPin,id,verifyPrivateEvidence,wording,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {pageLimit} from '../claim-collections/collection-job-journal.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {sourceDay} from '../claim-collections/mortgage-endorsements.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {workpaperToday} from './policy-reviews.js';
import {signedJobAccess} from './signed-job-base.js';

export const pendingChangeTable='roof_ops.wip_pending_change_event';
const commands=['action','expectedRevision','expectedSha256'];
const facts=['kind','reference','sourceParty','observedDate','amountCents','description','evidence','reason'];
const fields=(p:V,keys:string[])=>Object.fromEntries(keys.map(k=>[k,p[k]]));
function parse(p:V):V{
  const head=headPin(p);
  if(p.action==='record_pending_change'){
    exact(p,[...commands,...facts]);
    if(!['pending_supplement','disputed_change'].includes(p.kind)||p.amountCents!==null&&(typeof p.amountCents!=='string'||!/^(0|-?[1-9]\d{0,14})$/.test(p.amountCents))||!head.expectedRevision&&p.reason!==null)
      return bad('Choose an outstanding supplement or disputed change and its sourced amount, or leave the amount unknown.');
    return {action:p.action,...head,kind:p.kind,reference:wording(p.reference,160,'the open change reference'),sourceParty:wording(p.sourceParty,200,'the party that stated the change'),
      observedDate:sourceDay(p.observedDate),amountCents:p.amountCents,description:sourceParagraph(p.description,1000,'the pending or disputed terms'),evidence:evidence(p.evidence),
      reason:head.expectedRevision?wording(p.reason,500,'the reason for revising or reopening the observation'):null};
  }
  exact(p,[...commands,'disposition','resolvedDate','reason','evidence']);
  if(p.action!=='close_pending_change'||!['withdrawn','settled','declined'].includes(p.disposition))return bad('Select the observed closure of this change.');
  return {action:p.action,...head,disposition:p.disposition,resolvedDate:sourceDay(p.resolvedDate),reason:sourceParagraph(p.reason,1000,'why this item closed'),evidence:evidence(p.evidence)};
}
const commandHash=(jobId:string,changeId:string|null,p:V)=>proposalHash({jobId,changeId,...p});
export const pendingDay=(e:V):string=>e.resolution?.resolvedDate??e.data.observedDate;
export const pendingVisible=(n:RequestContext,e:V)=>n.grants.includes('documents:read')||e.data.evidence.kind!=='job_document'&&e.resolution?.evidence.kind!=='job_document';
export async function pendingChangeHistory(c:PoolClient,job:V,changeId:string,through?:number){
  const {rows}=await c.query('SELECT * FROM '+pendingChangeTable+' WHERE job_id=$1 AND change_id=$2 AND ($3::int IS NULL OR revision<=$3) ORDER BY revision',[job.id,changeId,through??null]);
  const records:{event:V;requestKey:string;requestSha256:string}[]=[];
  for(const r of rows){
    const e=r.event,prev=records.at(-1)?.event;
    if(!e||e.id!==r.id||e.jobId!==job.id||r.job_id!==job.id||e.branchId!==job.branchId||r.branch_id!==job.branchId||e.customerId!==job.customerId||r.customer_id!==job.customerId||
      e.actor!==r.actor||e.changeId!==changeId||r.change_id!==changeId||e.revision!==r.revision||e.revision!==(prev?.revision??0)+1||e.previousSha256!==r.previous_sha256||
      e.previousSha256!==(prev?.sha256??null)||(!prev&&e.id!==changeId)||e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256||
      (e.data.evidence.versionId??null)!==r.source_version_id||(e.resolution?.evidence.versionId??null)!==r.resolution_version_id||prev&&pendingDay(e)<pendingDay(prev))return workpaperCorrupt();
    try{
      const head={action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256};
      const p=parse({...head,...(e.status==='open'?e.data:e.resolution)});
      if(p.action==='record_pending_change'?(e.status!=='open'||e.resolution!==null||proposalHash(fields(p,facts))!==proposalHash(e.data)):
        (!prev||prev.status!=='open'||e.status!=='closed'||proposalHash(prev.data)!==proposalHash(e.data)||proposalHash(fields(p,['disposition','resolvedDate','reason','evidence']))!==proposalHash(e.resolution)))return workpaperCorrupt();
      if(commandHash(job.id,prev?changeId:null,p)!==r.request_sha256)return workpaperCorrupt();
    }catch{return workpaperCorrupt();}
    await verifyPrivateEvidence(c,job.id,e.data.evidence,false);if(e.resolution)await verifyPrivateEvidence(c,job.id,e.resolution.evidence,false);
    records.push({event:{...e,sha256:r.event_sha256},requestKey:r.request_key,requestSha256:r.request_sha256});
  }
  return records;
}
export async function pendingPreservation(c:PoolClient,now:RequestContext){
  if(!['jobs:read','contracts:read','finance:read'].every(g=>now.grants.includes(g)))return [];
  const ids=(await c.query('SELECT p.change_id,j.id,j.branch_id,j.customer_id FROM '+pendingChangeTable+' p JOIN roof_ops.job j ON (p.tenant_id,p.entity_id,p.job_id,p.branch_id,p.customer_id)='+
    '(j.tenant_id,j.entity_id,j.id,j.branch_id,j.customer_id) WHERE p.revision=1 AND j.branch_id=ANY($1::uuid[]) ORDER BY j.id,p.change_id',[now.branchIds])).rows;
  const out:V[]=[];for(const r of ids)for(const entry of await pendingChangeHistory(c,{id:r.id,branchId:r.branch_id,customerId:r.customer_id},r.change_id))
    out.push(pendingVisible(now,entry.event)?entry:{id:entry.event.id,jobId:r.id,revision:entry.event.revision,sha256:entry.event.sha256,restricted:true});
  return out;
}
export function registerPendingChanges(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const D='/v1/jobs/:jobId/wip-workpaper/pending-changes',opts={preHandler:guard};
  for(const suffix of ['','/:changeId','/:changeId/revisions/:revision'])app.get(D+suffix,opts,async(req,reply)=>{
    const ctx=context(req),p=req.params as V,jobId=id(p.jobId),q=req.query as V;exact(q,suffix?[]:['afterId','limit'],[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      const canRecord=now.grants.includes('finance:write')&&job.state!=='archived',docs=now.grants.includes('documents:read');
      if(!suffix){
        const after=q.afterId===undefined?null:id(q.afterId),limit=pageLimit(q.limit),items:V[]=[];
        const {rows}=await c.query('SELECT change_id FROM (SELECT DISTINCT ON(change_id) change_id,source_version_id,resolution_version_id FROM '+pendingChangeTable+
          ' WHERE job_id=$1 AND ($2::uuid IS NULL OR change_id>$2) ORDER BY change_id,revision DESC) heads WHERE ($3 OR source_version_id IS NULL AND resolution_version_id IS NULL) ORDER BY change_id LIMIT $4',[jobId,after,docs,limit+1]);
        for(const row of rows.slice(0,limit)){const r=(await pendingChangeHistory(c,job,row.change_id)).at(-1)??workpaperCorrupt();if(!pendingVisible(now,r.event))return workpaperCorrupt();items.push(r.event);}
        return {items,nextAfterId:rows.length>limit?items.at(-1)!.changeId:null,canRecord,scope:docs?'available':'restricted',financialEffect:'none'};
      }
      const revision=p.revision===undefined?undefined:workpaperRevision(p.revision),r=(await pendingChangeHistory(c,job,id(p.changeId),revision)).at(-1)??workpaperMissing();
      if(revision!==undefined&&revision!==r.event.revision)return workpaperMissing();if(!pendingVisible(now,r.event))requireGrant(now,'documents:read',job.branchId);
      return revision!==undefined?{event:r.event}:{latest:r.event,canRecord,canClose:canRecord&&r.event.status==='open',financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  for(const suffix of ['','/:changeId'])app.post(D+suffix,opts,async(req,reply)=>{
    const ctx=context(req),p=req.params as V,jobId=id(p.jobId),changeId=p.changeId?id(p.changeId):null,key=requestKey(req),cmd=parse(req.body as V),hash=commandHash(jobId,changeId,cmd);
    exact(req.query as V,[]);const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);for(const g of ['finance:read','finance:write'])requireGrant(now,g,job.branchId);
      const used=(await c.query('SELECT id,job_id,change_id,request_sha256 FROM '+pendingChangeTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(used){
        if(used.job_id!==jobId||used.request_sha256!==hash)return workpaperConflict('This request key belongs to another change observation.');
        const r=(await pendingChangeHistory(c,job,used.change_id)).find(i=>i.event.id===used.id)??workpaperCorrupt();if(!pendingVisible(now,r.event))requireGrant(now,'documents:read',job.branchId);
        return {event:r.event,replayed:true};
      }
      const prior=changeId?(await pendingChangeHistory(c,job,changeId)).at(-1)?.event??workpaperMissing():null;
      if(job.state==='archived'||cmd.expectedRevision!==(prior?.revision??0)||cmd.expectedSha256!==(prior?.sha256??null))return workpaperConflict('Refresh the current job and pending change.');
      if(prior&&!pendingVisible(now,prior)||cmd.evidence.kind==='job_document')requireGrant(now,'documents:read',job.branchId);await verifyPrivateEvidence(c,jobId,cmd.evidence,true);
      const open=cmd.action==='record_pending_change',date=open?cmd.observedDate:cmd.resolvedDate;
      if(date>workpaperToday()||prior&&date<pendingDay(prior))return bad('Use the actual observation or resolution date in chronological order through today.');
      if(!open&&prior?.status!=='open')return workpaperConflict('Choose an open item before recording its disposition.');
      const data=open?fields(cmd,facts):prior!.data,resolution=open?null:fields(cmd,['disposition','resolvedDate','reason','evidence']);
      if(open&&prior?.status==='open'&&proposalHash({...data,reason:null})===proposalHash({...prior.data,reason:null}))return workpaperConflict('Change the observed terms, amount or source before recording a new edition.');
      const eid=randomUUID(),e={id:eid,changeId:changeId??eid,jobId,customerId:job.customerId,branchId:job.branchId,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,
        actor:now.subject,action:cmd.action,createdAt:new Date().toISOString(),status:open?'open':'closed',data,resolution,financialEffect:'none'},sha256=proposalHash(e);
      await c.query('INSERT INTO '+pendingChangeTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,change_id,id,revision,actor,previous_revision,previous_sha256,source_version_id,resolution_version_id,event,event_sha256,request_key,request_sha256) '+
        'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)',[now.tenantId,now.entityId,job.branchId,jobId,job.customerId,e.changeId,e.id,e.revision,now.subject,prior?.revision??null,e.previousSha256,
          data.evidence.versionId??null,resolution?.evidence.versionId??null,e,sha256,key,hash]);return {event:{...e,sha256},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
