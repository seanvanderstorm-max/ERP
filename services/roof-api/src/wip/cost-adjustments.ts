import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {id,verifyPrivateEvidence,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {adjustmentBasis,adjustmentInput,adjustmentTable,adjustmentTotals,applyCostAdjustment,classPin,costAdjustmentHistory} from './cost-adjustment-journal.js';
import {classAccess,classificationHistory} from './cost-classification.js';
import {jobInventories} from './cost-inventory.js';
import {accountingCutoff} from './policy-assignments.js';
import {signedJobAccess} from './signed-job-base.js';

type History=Awaited<ReturnType<typeof costAdjustmentHistory>>;
function access(now:RequestContext,history:History,r:History['records'][number]){
  const v=classAccess(now,r.classification),e=r.event;
  const hidden=history.records.some(i=>i.event.classification.sha256===e.classification.sha256&&i.event.revision<=e.revision&&i.event.evidence.kind==='job_document')&&!now.grants.includes('documents:read');
  return {visible:v.visible&&!hidden,summary:v.summary?{id:e.id,revision:e.revision,sha256:e.sha256,adjustedTotals:e.adjustedTotals,reversedCents:e.reversedCents}:null};
}
export const retainedAdjustmentAccess=access;
export async function datedAdjustments(c:PoolClient,job:V,cutoff:string,through?:number){
  const {assignments,records:inventories}=await jobInventories(c,job,cutoff),classes=await classificationHistory(c,job,cutoff,assignments,inventories);
  return {assignments,inventories,classes,history:await costAdjustmentHistory(c,job,cutoff,classes,through)};
}
export function registerCostAdjustments(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const Q='/v1/jobs/:jobId/wip-workpaper/cost-classifications/:cutoff/adjustments',opts={preHandler:guard};
  for(const suffix of ['','/revisions/:revision'])app.get(Q+suffix,opts,async(req,reply)=>{
    const ctx=context(req),p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),q=req.query as V;exact(q,suffix?[]:['classificationRevision'],[]);
    const rev=p.revision===undefined?undefined:workpaperRevision(p.revision),selected=q.classificationRevision===undefined?undefined:workpaperRevision(q.classificationRevision);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      const {assignments,inventories,classes,history}=await datedAdjustments(c,job,cutoff,rev),head=history.records.at(-1);
      if(rev!==undefined){if(head?.event.revision!==rev)return workpaperMissing();const v=access(now,history,head);return v.visible?{event:head.event}:{event:null,restricted:true,summary:v.summary};}
      const latest=classes.at(-1),r=selected===undefined?latest:classes[selected-1]??workpaperMissing(),e=r?.event;
      const current=!!e&&latest?.event.id===e.id&&inventories.at(-1)?.event.sha256===e.inventory.sha256&&assignments.at(-1)?.event.sha256===r!.inventory.event.assignment.sha256;
      const events=history.records.filter(a=>a.event.classification.sha256===e?.sha256),last=events.at(-1),v=last?access(now,history,last):null,cl=r?classAccess(now,r):null;
      const b=e?(history.bases.get(e.revision)??await adjustmentBasis(c,job,e)):null,restricted=!!e&&(!cl?.visible||!!last&&!v?.visible);
      const permitted=!!r&&!restricted&&latest?.event.id===e?.id&&job.state!=='archived'&&now.grants.includes('finance:write')&&!b?.closed;
      return {jobId,cutoff,classification:e&&cl?.visible?classPin(e):null,sourceCurrent:current,revision:head?.event.revision??0,sha256:head?.event.sha256??null,
        restricted,originalTotals:cl?.summary?.totals??null,adjustedTotals:b&&cl?.summary?adjustmentTotals(b).adjustedTotals:null,reversedCents:b&&cl?.summary?adjustmentTotals(b).reversedCents:null,
        items:!restricted&&b?[...b.costs].map(([key,r])=>({key,source:r.source,applicableRules:r.applicableRules,buckets:[...r.buckets.values()]})):[],
        events:restricted?[]:events.map(a=>a.event),closed:b?.closed??false,canRecord:permitted&&current,canVoid:permitted&&!!b?.active.size,canClose:permitted&&!!b?.active.size,financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(Q,opts,async(req,reply)=>{
    const ctx=context(req),p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),request=requestKey(req),cmd=adjustmentInput(req.body as V),hash=proposalHash({jobId,cutoff,...cmd});exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);for(const g of ['finance:read','finance:write'])requireGrant(now,g,job.branchId);
      const {assignments,inventories,classes,history}=await datedAdjustments(c,job,cutoff),head=history.records.at(-1)?.event,r=classes.at(-1);
      const used=(await c.query('SELECT id,request_sha256 FROM '+adjustmentTable+' WHERE actor=$1 AND request_key=$2',[now.subject,request])).rows[0];
      if(used){
        if(used.request_sha256!==hash)return workpaperConflict('This request key belongs to another cost correction.');
        const saved=history.records.find(r=>r.event.id===used.id)??workpaperCorrupt(),v=access(now,history,saved);return v.visible?{event:saved.event,replayed:true}:{event:null,restricted:true,summary:v.summary,replayed:true};
      }
      if(!r||job.state==='archived'||cmd.expectedRevision!==(head?.revision??0)||cmd.expectedSha256!==(head?.sha256??null)||cmd.classificationRevision!==r.event.revision||
        cmd.classificationSha256!==r.event.sha256)return workpaperConflict('Refresh the current classification and adjustment history before writing.');
      const last=history.records.filter(v=>v.event.classification.sha256===r.event.sha256).at(-1);
      if(!classAccess(now,r).visible||last&&!access(now,history,last).visible)return workpaperConflict('Access to the retained classification and supporting adjustments is required.');
      if(cmd.action==='adjust_cost'&&(r.event.inventory.sha256!==inventories.at(-1)?.event.sha256||r.inventory.event.assignment.sha256!==assignments.at(-1)?.event.sha256))
        return workpaperConflict('Resolve the updated inventory and classification before adding another adjustment.');
      if(cmd.evidence.kind==='job_document')requireGrant(now,'documents:read',job.branchId);await verifyPrivateEvidence(c,jobId,cmd.evidence,true);
      const basis=history.bases.get(r.event.revision)??await adjustmentBasis(c,job,r.event),data=applyCostAdjustment(basis,cmd,cutoff);
      const e={id:randomUUID(),jobId,branchId:job.branchId,customerId:job.customerId,cutoff,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,actor:now.subject,
        createdAt:new Date().toISOString(),action:cmd.action,classification:classPin(r.event),adjustmentDate:cmd.adjustmentDate,reason:cmd.reason,evidence:cmd.evidence,...data,financialEffect:'none'},sha256=proposalHash(e);
      await c.query('INSERT INTO '+adjustmentTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,cutoff,id,revision,previous_revision,previous_sha256,actor,classification_revision,classification_sha256,document_version_id,event,event_sha256,request_key,request_sha256) '+
        'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)',[now.tenantId,now.entityId,job.branchId,jobId,job.customerId,cutoff,e.id,e.revision,head?.revision??null,e.previousSha256,
          now.subject,r.event.revision,r.event.sha256,cmd.evidence.versionId??null,e,sha256,request,hash]);return {event:{...e,sha256},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
