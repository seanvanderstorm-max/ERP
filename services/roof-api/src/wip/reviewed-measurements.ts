import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {id,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {measurementCandidate,measurementHistory,measurementInput,measurementVisible,measurePin,measureTable,type MeasurementReceipt} from './measurement-journal.js';
import {accountingCutoff} from './policy-assignments.js';
import {signedJobAccess} from './signed-job-base.js';
const issued=(r:MeasurementReceipt|undefined,d:V)=>!!r&&r.event.data.position.price.sha256===d.position.price.sha256&&r.event.data.position.forecast.sha256===d.position.forecast.sha256&&r.event.data.ceiling?.sha256===d.ceiling?.sha256;
export function registerReviewedMeasurements(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const M='/v1/jobs/:jobId/wip-workpaper/measurements/:cutoff',opts={preHandler:guard};
  for(const suffix of ['','/revisions/:revision'])app.get(M+suffix,opts,async(req,reply)=>{
    const p=req.params as V,ctx=context(req),jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),rev=p.revision===undefined?undefined:workpaperRevision(p.revision);exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      const history=await measurementHistory(c,job,rev),head=history.at(-1);if(rev!==undefined){if(head?.event.revision!==rev)return workpaperMissing();return measurementVisible(now,head)?{event:head.event}:{event:null,restricted:true};}
      const here=history.filter(r=>r.event.cutoff===cutoff),last=here.at(-1),pending=last?.event.action==='prepare_measurement'?last:null,accepted=here.filter(r=>r.event.decision==='accept').at(-1);
      const current=await measurementCandidate(c,now,job,cutoff,history),d=current.candidate,writable=job.state!=='archived',canReview=writable&&!!pending&&measurementVisible(now,pending)&&pending.event.actor!==now.subject&&now.grants.includes('finance:review');
      return {jobId,cutoff,revision:head?.event.revision??0,sha256:head?.event.sha256??null,...current,items:here.filter(r=>measurementVisible(now,r)).map(r=>r.event),accepted:accepted&&measurementVisible(now,accepted)?accepted.event:null,
        pending:pending&&measurementVisible(now,pending)?pending.event:null,canPrepare:!!d&&d.status==='available'&&!pending&&!issued(accepted,d)&&writable&&now.grants.includes('finance:write'),
        canReview,canAccept:canReview&&!!d&&d.sha256===pending!.event.data.sha256,financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(M,opts,async(req,reply)=>{
    const p=req.params as V,ctx=context(req),jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),cmd=measurementInput(req.body as V),key=requestKey(req),hash=proposalHash({jobId,cutoff,...cmd});exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);requireGrant(now,'finance:read',job.branchId);requireGrant(now,cmd.action==='prepare_measurement'?'finance:write':'finance:review',job.branchId);
      const history=await measurementHistory(c,job),head=history.at(-1),here=history.filter(r=>r.event.cutoff===cutoff),last=here.at(-1),open=last?.event.action==='prepare_measurement'?last:null;
      const used=(await c.query('SELECT id,request_sha256 FROM '+measureTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(used){if(used.request_sha256!==hash)return workpaperConflict('This key belongs to another measurement.');const r=history.find(i=>i.event.id===used.id)??workpaperCorrupt();
        return measurementVisible(now,r)?{event:r.event,replayed:true}:{event:null,restricted:true,replayed:true};}
      if(job.state==='archived'||cmd.expectedRevision!==(head?.event.revision??0)||cmd.expectedSha256!==(head?.event.sha256??null))return workpaperConflict('Refresh the job measurement journal before submitting a decision.');
      let data:V,target:V|null=null,decision:string|null=null;
      if(cmd.action==='prepare_measurement'){
        const {candidate}=await measurementCandidate(c,now,job,cutoff,history);
        if(!candidate||candidate.status!=='available'||candidate.sha256!==cmd.candidateSha256||open||issued(here.filter(i=>i.event.decision==='accept').at(-1),candidate))
          return workpaperConflict('Select a changed, usable measurement on the current basis and resolve any open proposal.');
        data=candidate;
      }else{
        if(!open||!measurementVisible(now,open)||open.event.actor===now.subject||cmd.targetId!==open.event.id||cmd.targetSha256!==open.event.sha256)return workpaperConflict('An independent reviewer must select the exact pending measurement.');
        if(cmd.decision==='accept'&&(await measurementCandidate(c,now,job,cutoff,history)).candidate?.sha256!==open.event.data.sha256)
          return workpaperConflict('The prior accepted measurement, price or forecast changed. Return the proposal for recalculation.');
        data=open.event.data;target=measurePin(open.event);decision=cmd.decision;
      }
      const e={id:randomUUID(),jobId,branchId:job.branchId,customerId:job.customerId,cutoff,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,actor:now.subject,
        createdAt:new Date().toISOString(),action:cmd.action,reason:cmd.reason,data,target,decision,financialEffect:'none'},sha256=proposalHash(e);
      await c.query('INSERT INTO '+measureTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,cutoff,id,revision,previous_revision,previous_sha256,actor,price_revision,price_sha256,forecast_revision,forecast_sha256,event,event_sha256,request_key,request_sha256) '+
        'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)',[now.tenantId,now.entityId,job.branchId,jobId,job.customerId,cutoff,e.id,e.revision,head?.event.revision??null,e.previousSha256,now.subject,
          data.position.price.revision,data.position.price.sha256,data.position.forecast.revision,data.position.forecast.sha256,e,sha256,key,hash]);return {event:{...e,sha256},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
