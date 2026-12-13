import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {id,verifyPrivateEvidence,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {pageLimit} from '../claim-collections/collection-job-journal.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {signedJobAccess} from './signed-job-base.js';

export type ReviewedSourceDefinition={
  table:string; path:string; recordAction:string;
  input:(p:V)=>V; pick:(cmd:V)=>V; sourceKey:(d:V)=>string; project:(e:V)=>V;
  validateObservation:(cmd:V,active:V|undefined)=>void;
  validateSource?:(c:PoolClient,now:RequestContext,job:V,sourceId:string|null,data:V)=>Promise<void>;
  relatedVisible?:(c:PoolClient,job:V,e:V)=>Promise<boolean>;
};
const pin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256});
const digest=(jobId:string,sourceId:string|null,cmd:V)=>proposalHash({jobId,sourceId,...cmd});
export const sourceVisible=(ctx:RequestContext,e:V)=>ctx.grants.includes('documents:read')||e.data.evidence.kind!=='job_document';
export function reviewedJobSources(def:ReviewedSourceDefinition){
  async function visible(c:PoolClient,now:RequestContext,job:V,e:V){
    return sourceVisible(now,e)&&(now.grants.includes('documents:read')||!def.relatedVisible||await def.relatedVisible(c,job,e));
  }
  async function history(c:PoolClient,job:V,sourceId:string,through?:number){
    const {rows}=await c.query('SELECT * FROM '+def.table+' WHERE job_id=$1 AND source_id=$2 AND ($3::int IS NULL OR revision<=$3) ORDER BY revision',[job.id,sourceId,through??null]);
    const out:{event:V;requestKey:string;requestSha256:string}[]=[];
    for(const r of rows){
      const e=r.event,prev=out.at(-1)?.event;
      if(!e||e.id!==r.id||e.sourceId!==sourceId||r.source_id!==sourceId||e.jobId!==job.id||r.job_id!==job.id||e.customerId!==job.customerId||r.customer_id!==job.customerId||
        e.branchId!==job.branchId||r.branch_id!==job.branchId||e.actor!==r.actor||e.revision!==r.revision||e.revision!==(prev?.revision??0)+1||e.previousSha256!==r.previous_sha256||
        e.previousSha256!==(prev?.sha256??null)||!prev&&e.id!==sourceId||proposalHash(e)!==r.event_sha256||e.financialEffect!=='none'||def.sourceKey(e.data)!==r.source_key||
        (e.data.evidence.versionId??null)!==r.document_version_id)return workpaperCorrupt();
      try{
        const h={action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256};let p:V;
        if(e.action===def.recordAction){
          p=def.input({...h,...e.data});if(e.status!=='pending'||e.review!==null||proposalHash(def.pick(p))!==proposalHash(e.data))return workpaperCorrupt();
        }else{
          if(!prev||prev.status!=='pending'||prev.actor===e.actor||proposalHash(e.review.proposed)!==proposalHash(pin(prev))||proposalHash(e.data)!==proposalHash(prev.data)||
            e.status!==(e.review.decision==='verify'?'verified':'returned'))return workpaperCorrupt();p=def.input({...h,decision:e.review.decision,reason:e.review.reason});
        }
        if(digest(job.id,prev?sourceId:null,p)!==r.request_sha256)return workpaperCorrupt();
      }catch{return workpaperCorrupt();}
      await verifyPrivateEvidence(c,job.id,e.data.evidence,false);out.push({event:{...e,sha256:r.event_sha256},requestKey:r.request_key,requestSha256:r.request_sha256});
    }
    return out;
  }
  async function preservation(c:PoolClient,now:RequestContext){
    if(!['jobs:read','contracts:read','finance:read'].every(g=>now.grants.includes(g)))return [];
    const ids=(await c.query('SELECT e.source_id,j.id,j.branch_id,j.customer_id FROM '+def.table+' e JOIN roof_ops.job j ON (e.tenant_id,e.entity_id,e.job_id,e.branch_id,e.customer_id)='+
      '(j.tenant_id,j.entity_id,j.id,j.branch_id,j.customer_id) WHERE e.revision=1 AND j.branch_id=ANY($1::uuid[]) ORDER BY j.id,e.source_id',[now.branchIds])).rows;
    const out:V[]=[];for(const j of ids)for(const r of await history(c,{id:j.id,branchId:j.branch_id,customerId:j.customer_id},j.source_id))out.push(await visible(c,now,{id:j.id,branchId:j.branch_id,customerId:j.customer_id},r.event)?r:
      {id:r.event.id,jobId:j.id,revision:r.event.revision,sha256:r.event.sha256,restricted:true});return out;
  }
  async function activeIdentityTaken(c:PoolClient,jobId:string,sourceId:string|null,key:string){
    const sql='SELECT 1 FROM (SELECT DISTINCT ON(source_id) source_key FROM '+def.table+
      ' WHERE job_id=$1 AND ($2::uuid IS NULL OR source_id<>$2) ORDER BY source_id,revision DESC) h WHERE source_key=$3 UNION ALL '+
      'SELECT 1 FROM (SELECT DISTINCT ON(source_id) source_key FROM '+def.table+
      " WHERE job_id=$1 AND ($2::uuid IS NULL OR source_id<>$2) AND event->>'status'='verified' ORDER BY source_id,revision DESC) v WHERE source_key=$3 LIMIT 1";
    return !!(await c.query(sql,[jobId,sourceId,key])).rowCount;
  }
  function register(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
    const C='/v1/jobs/:jobId/wip-workpaper/'+def.path,opts={preHandler:guard};
    for(const suffix of ['','/:sourceId','/:sourceId/revisions/:revision'])app.get(C+suffix,opts,async(req,reply)=>{
      const p=req.params as V,jobId=id(p.jobId),q=req.query as V,ctx=context(req);exact(q,suffix?[]:['afterId','limit'],[]);
      const result=await withScope(pool,ctx,async c=>{
        const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);const docs=now.grants.includes('documents:read'),canRecord=job.state!=='archived'&&now.grants.includes('finance:write');
        if(!suffix){
          const limit=pageLimit(q.limit),after=q.afterId===undefined?null:id(q.afterId),items:V[]=[];
          let cursor=after;
          while(items.length<=limit){
            const {rows}=await c.query('SELECT source_id FROM (SELECT DISTINCT ON(source_id) source_id,document_version_id FROM '+def.table+' WHERE job_id=$1 AND ($2::uuid IS NULL OR source_id>$2) '+
              'ORDER BY source_id,revision DESC) heads WHERE ($3 OR document_version_id IS NULL) ORDER BY source_id LIMIT $4',[jobId,cursor,docs,limit+1]);
            for(const r of rows){const e=(await history(c,job,r.source_id)).at(-1)!.event;if(await visible(c,now,job,e))items.push(e);if(items.length>limit)break;}
            if(rows.length<=limit)break;cursor=rows.at(-1)!.source_id;
          }
          return {items:items.slice(0,limit),nextAfterId:items.length>limit?items[limit-1]!.sourceId:null,scope:docs?'available':'restricted',canRecord,financialEffect:'none'};
        }
        const revision=p.revision===undefined?undefined:workpaperRevision(p.revision),h=await history(c,job,id(p.sourceId),revision),e=h.at(-1)?.event??workpaperMissing();
        if(revision!==undefined&&e.revision!==revision)return workpaperMissing();if(!await visible(c,now,job,e))requireGrant(now,'documents:read',job.branchId);
        if(revision!==undefined)return {event:e};
        const active=h.filter(v=>v.event.status==='verified').at(-1)?.event,canInspect=!active||await visible(c,now,job,active);
        return {latest:e,active:active&&canInspect?def.project(active):null,canRecord:canInspect&&canRecord&&e.status!=='pending',
          canReview:canInspect&&job.state!=='archived'&&now.grants.includes('finance:review')&&e.status==='pending'&&e.actor!==now.subject,financialEffect:'none'};
      },true);return reply.header('Cache-Control','private, no-store').send(result);
    });
    for(const suffix of ['','/:sourceId'])app.post(C+suffix,opts,async(req,reply)=>{
      const ctx=context(req),p=req.params as V,jobId=id(p.jobId),sourceId=p.sourceId?id(p.sourceId):null,cmd=def.input(req.body as V),key=requestKey(req),hash=digest(jobId,sourceId,cmd);exact(req.query as V,[]);
      const result=await withScope(pool,ctx,async c=>{
        const {now,job}=await signedJobAccess(c,ctx,jobId,true);requireGrant(now,'finance:read',job.branchId);requireGrant(now,cmd.action===def.recordAction?'finance:write':'finance:review',job.branchId);
        const used=(await c.query('SELECT job_id,source_id,id,request_sha256 FROM '+def.table+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
        if(used){
          if(used.job_id!==jobId||used.request_sha256!==hash)return workpaperConflict('This key belongs to another source observation or review.');
          const e=(await history(c,job,used.source_id)).find(v=>v.event.id===used.id)?.event??workpaperCorrupt();if(!await visible(c,now,job,e))requireGrant(now,'documents:read',job.branchId);return {event:e,replayed:true};
        }
        const h=sourceId?await history(c,job,sourceId):[],prev=h.at(-1)?.event,active=h.filter(v=>v.event.status==='verified').at(-1)?.event;
        if(sourceId&&!prev)return workpaperMissing();if(job.state==='archived'||cmd.expectedRevision!==(prev?.revision??0)||cmd.expectedSha256!==(prev?.sha256??null))return workpaperConflict('Refresh the active job and current source.');
        if(prev&&!await visible(c,now,job,prev)||active&&!await visible(c,now,job,active))requireGrant(now,'documents:read',job.branchId);
        let data:V,status:string,review:V|null=null;
        if(cmd.action===def.recordAction){
          if(prev?.status==='pending')return workpaperConflict('Decide the current source observation before recording a revision.');
          def.validateObservation(cmd,active);
          data=def.pick(cmd);status='pending';
          if(active&&proposalHash({...active.data,reason:null})===proposalHash({...data,reason:null}))return workpaperConflict('Change the source terms or its evidence before saving another edition.');
        }else{
          if(!prev||prev.status!=='pending'||now.subject===prev.actor)return workpaperConflict('An independent authorized reviewer must decide the pending source.');
          data=prev.data;status=cmd.decision==='verify'?'verified':'returned';review={decision:cmd.decision,reason:cmd.reason,proposed:pin(prev)};
        }
        if(data.evidence.kind==='job_document')requireGrant(now,'documents:read',job.branchId);await verifyPrivateEvidence(c,jobId,data.evidence,status!=='returned');
        if(status!=='returned'&&def.validateSource)await def.validateSource(c,now,job,sourceId,data);
        const identity=def.sourceKey(data);if(status!=='returned'&&await activeIdentityTaken(c,jobId,sourceId,identity))return workpaperConflict('This source system and account already contain the same document line on this job.');
        const eid=randomUUID(),e={id:eid,sourceId:sourceId??eid,jobId,branchId:job.branchId,customerId:job.customerId,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,
          actor:now.subject,createdAt:new Date().toISOString(),action:cmd.action,status,data,review,financialEffect:'none'},sha256=proposalHash(e);
        await c.query('INSERT INTO '+def.table+'(tenant_id,entity_id,branch_id,job_id,customer_id,source_id,id,revision,previous_revision,previous_sha256,actor,document_version_id,source_key,event,event_sha256,request_key,request_sha256) '+
          'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)',[now.tenantId,now.entityId,job.branchId,jobId,job.customerId,e.sourceId,e.id,e.revision,prev?.revision??null,e.previousSha256,
            now.subject,data.evidence.versionId??null,identity,e,sha256,key,hash]);return {event:{...e,sha256},replayed:false};
      });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
    });
  }

  return {history,preservation,register};
}
