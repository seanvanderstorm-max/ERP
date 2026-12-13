import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,id,verifyPrivateEvidence,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {ceilingHistory,ceilingInput,ceilingTable,ceilingVisible,currentCeilingBasis} from './ceiling-journal.js';
import {workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {accountingCutoff} from './policy-assignments.js';
import {workpaperToday} from './policy-reviews.js';
import {signedJobAccess} from './signed-job-base.js';

export function registerCompletionCeilings(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const C='/v1/jobs/:jobId/wip-workpaper/measurements/:cutoff/completion-ceiling',opts={preHandler:guard};
  for(const suffix of ['','/revisions/:revision'])app.get(C+suffix,opts,async(req,reply)=>{
    const p=req.params as V,ctx=context(req),jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),rev=p.revision===undefined?undefined:workpaperRevision(p.revision);exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      const rows=await ceilingHistory(c,job,cutoff,rev),head=rows.at(-1);if(rev!==undefined){if(head?.event.revision!==rev)return workpaperMissing();return ceilingVisible(now,head)?{event:head.event}:{event:null,restricted:true};}
      const b=await currentCeilingBasis(c,now,job,cutoff),r=rows.filter(i=>i.event.data.sha256===b.candidate?.sha256).at(-1),hidden=!!r&&!ceilingVisible(now,r);
      return {jobId,cutoff,revision:head?.event.revision??0,sha256:head?.event.sha256??null,candidateState:hidden?'restricted':b.candidateState,candidate:hidden?null:b.candidate,
        current:r&&!hidden?r.event:null,items:rows.filter(i=>ceilingVisible(now,i)).map(i=>i.event),canDecide:!!b.candidate&&!hidden&&job.state!=='archived'&&now.subject!==b.preparer&&now.grants.includes('finance:review'),financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(C,opts,async(req,reply)=>{
    const p=req.params as V,ctx=context(req),jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),cmd=ceilingInput(req.body as V),key=requestKey(req),hash=proposalHash({jobId,cutoff,...cmd});exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);for(const g of ['finance:read','finance:review'])requireGrant(now,g,job.branchId);
      const rows=await ceilingHistory(c,job,cutoff),head=rows.at(-1)?.event,used=(await c.query('SELECT id,request_sha256 FROM '+ceilingTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(used){if(used.request_sha256!==hash)return workpaperConflict('This key belongs to a different ceiling review.');const r=rows.find(i=>i.event.id===used.id)??workpaperCorrupt();return ceilingVisible(now,r)?{event:r.event,replayed:true}:{event:null,restricted:true,replayed:true};}
      const b=await currentCeilingBasis(c,now,job,cutoff),data=b.candidate,last=rows.filter(r=>r.event.data.sha256===data?.sha256).at(-1);
      if(!data||data.sha256!==cmd.candidateSha256||job.state==='archived'||now.subject===b.preparer||last&&!ceilingVisible(now,last)||cmd.expectedRevision!==(head?.revision??0)||cmd.expectedSha256!==(head?.sha256??null))
        return workpaperConflict('An independent controller must select the exact current overage and refresh its decision history.');
      if(cmd.decisionDate<cutoff||cmd.decisionDate>workpaperToday()||last&&cmd.decisionDate<last.event.decisionDate)return bad('Use the actual controller decision date, on or after the cutoff and prior decision and through today.');
      if(last&&last.event.decision===cmd.decision&&last.event.decisionDate===cmd.decisionDate&&last.event.reason===cmd.reason&&proposalHash(last.event.evidence)===proposalHash(cmd.evidence))return workpaperConflict('The same ceiling disposition and source have already been recorded.');
      if(cmd.evidence.kind==='job_document')requireGrant(now,'documents:read',job.branchId);await verifyPrivateEvidence(c,jobId,cmd.evidence,true);
      const e={id:randomUUID(),jobId,branchId:job.branchId,customerId:job.customerId,cutoff,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,actor:now.subject,createdAt:new Date().toISOString(),
        action:cmd.action,data,decision:cmd.decision,decisionDate:cmd.decisionDate,reason:cmd.reason,evidence:cmd.evidence,financialEffect:'none'},sha256=proposalHash(e);
      await c.query('INSERT INTO '+ceilingTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,cutoff,id,revision,previous_revision,previous_sha256,actor,price_revision,price_sha256,forecast_revision,forecast_sha256,document_version_id,event,event_sha256,request_key,request_sha256) '+
        'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)',[now.tenantId,now.entityId,job.branchId,jobId,job.customerId,cutoff,e.id,e.revision,head?.revision??null,e.previousSha256,now.subject,data.position.price.revision,data.position.price.sha256,
          data.position.forecast.revision,data.position.forecast.sha256,e.evidence.versionId??null,e,sha256,key,hash]);return {event:{...e,sha256},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
