import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,id,verifyPrivateEvidence,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {pageLimit} from '../claim-collections/collection-job-journal.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperConflict,workpaperCorrupt,workpaperMissing,workpaperRevision} from './contract-facts.js';
import {latestLossPosition,lossHistory,lossInput,lossItems,lossPin,lossTable,lossVisible} from './loss-review-journal.js';
import {accountingCutoff} from './policy-assignments.js';
import {workpaperToday} from './policy-reviews.js';
import {policyBranch} from './recognition-policies.js';
import {signedJobAccess} from './signed-job-base.js';

export async function lossQueue(c:PoolClient,now:RequestContext,branchId:string,status:string,after:string|null,limit:number){
  const items:V[]=[],cache=new Map<string,{job:V;items:ReturnType<typeof lossItems>}>();let cursor=after;
  while(items.length<=limit){
    const {rows}=await c.query('SELECT * FROM (SELECT DISTINCT ON(loss_id) loss_id,job_id,cutoff::text AS day,event FROM '+lossTable+
      " WHERE branch_id=$1 AND ($2::uuid IS NULL OR loss_id>$2) ORDER BY loss_id,revision DESC) heads WHERE ($3='all' OR ($3='open')=(event->>'action'='route_loss')) ORDER BY loss_id LIMIT 64",[branchId,cursor,status]);
    for(const row of rows){
      const key=row.job_id+'/'+row.day;let saved=cache.get(key);if(!saved){const {job}=await signedJobAccess(c,now,row.job_id);if(job.branchId!==branchId)return workpaperCorrupt();
        saved={job,items:lossItems(await lossHistory(c,job,row.day))};cache.set(key,saved);}
      const item=saved.items.find(i=>i.lossId===row.loss_id)??workpaperCorrupt(),last=item.review??item.routing;
      if(!lossVisible(now,last))continue;const e=last.event;
      items.push({jobId:e.jobId,jobNumber:saved.job.number,jobName:saved.job.name,cutoff:e.cutoff,lossId:e.lossId,status:item.status,owner:e.owner,dueDate:e.dueDate,exposureCents:e.exposureCents,
        source:lossPin(e),apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/loss-reviews/'+e.cutoff});if(items.length>limit)break;
    }
    if(rows.length<64||items.length>limit)break;cursor=rows.at(-1)!.loss_id;
  }
  return {items:items.slice(0,limit),nextAfterId:items.length>limit?items[limit-1]!.lossId:null};
}
export function registerLossReviews(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const L='/v1/jobs/:jobId/wip-workpaper/loss-reviews/:cutoff',opts={preHandler:guard};
  app.get('/v1/branches/:branchId/wip-loss-reviews',opts,async(req,reply)=>{
    const ctx=context(req),q=req.query as V,branch=id((req.params as V).branchId);exact(q,['status','afterId','limit'],[]);
    const status=q.status??'open';if(!['open','reviewed','all'].includes(status))return bad('Choose open, reviewed or all forecast losses.');const after=q.afterId===undefined?null:id(q.afterId),limit=pageLimit(q.limit);
    const result=await withScope(pool,ctx,async c=>{const now=await policyBranch(c,ctx,branch);requireGrant(now,'contracts:read',branch);return {...await lossQueue(c,now,branch,status,after,limit),financialEffect:'none'};},true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  for(const suffix of ['','/revisions/:revision'])app.get(L+suffix,opts,async(req,reply)=>{
    const p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),ctx=context(req),rev=p.revision===undefined?undefined:workpaperRevision(p.revision);exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);const history=await lossHistory(c,job,cutoff,rev),head=history.at(-1);
      if(rev!==undefined){if(head?.event.revision!==rev)return workpaperMissing();return lossVisible(now,head)?{event:head.event}:{event:null,restricted:true};}
      const current=await latestLossPosition(c,now,job,cutoff),candidate=current.candidate,all=lossItems(history),open=all.find(r=>r.status==='open'),visible=!head||lossVisible(now,head);
      const items=all.filter(i=>lossVisible(now,i.review??i.routing)).map(i=>({lossId:i.lossId,status:i.status,routing:i.routing.event,review:i.review?.event??null}));
      const previous=candidate&&all.some(i=>i.routing.event.position.price.sha256===candidate.price.sha256&&i.routing.event.position.forecast.sha256===candidate.forecast.sha256);
      return {jobId,cutoff,revision:head?.event.revision??0,sha256:head?.event.sha256??null,...current,items,canRoute:!!candidate&&candidate.exposureCents!=='0'&&!previous&&!open&&visible&&job.state!=='archived'&&now.grants.includes('finance:write'),
        canReview:!!open&&visible&&open.routing.event.actor!==now.subject&&job.state!=='archived'&&now.grants.includes('finance:review'),financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(L,opts,async(req,reply)=>{
    const p=req.params as V,ctx=context(req),jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff),cmd=lossInput(req.body as V),key=requestKey(req),hash=proposalHash({jobId,cutoff,...cmd});exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId,true);requireGrant(now,'finance:read',job.branchId);requireGrant(now,cmd.action==='route_loss'?'finance:write':'finance:review',job.branchId);
      const history=await lossHistory(c,job,cutoff),head=history.at(-1),used=(await c.query('SELECT id,request_sha256 FROM '+lossTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(used){if(used.request_sha256!==hash)return workpaperConflict('This request key belongs to a different loss record.');const r=history.find(v=>v.event.id===used.id)??workpaperCorrupt();
        return lossVisible(now,r)?{event:r.event,replayed:true}:{event:null,restricted:true,replayed:true};}
      if(job.state==='archived'||head&&!lossVisible(now,head)||cmd.expectedRevision!==(head?.event.revision??0)||cmd.expectedSha256!==(head?.event.sha256??null))return workpaperConflict('Refresh the current loss and its supporting evidence.');
      const eventId=randomUUID(),today=workpaperToday(),all=lossItems(history),open=all.find(i=>i.status==='open');let fields:V;
      if(cmd.action==='route_loss'){
        const {candidate}=await latestLossPosition(c,now,job,cutoff);
        if(open||!candidate||candidate.exposureCents==='0'||candidate.price.revision!==cmd.priceRevision||candidate.price.sha256!==cmd.priceSha256||candidate.forecast.revision!==cmd.forecastRevision||candidate.forecast.sha256!==cmd.forecastSha256||
          all.some(i=>i.routing.event.position.price.sha256===cmd.priceSha256&&i.routing.event.position.forecast.sha256===cmd.forecastSha256))return workpaperConflict('Choose a new, current loss and resolve any already open referral.');
        if(cmd.routedDate<cutoff||cmd.routedDate>today)return bad('Use the actual referral date between the cutoff and today.');
        const {exposureCents,...position}=candidate;fields={lossId:eventId,position,exposureCents,owner:cmd.owner,routedDate:cmd.routedDate,dueDate:cmd.dueDate,target:null,reviewDate:null,treatment:null};
      }else{
        const prior=open?.routing.event;if(!prior||prior.actor===now.subject||prior.id!==cmd.targetId||prior.sha256!==cmd.targetSha256)return workpaperConflict('An independent controller must select the exact open referral.');
        if(cmd.reviewDate<prior.routedDate||cmd.reviewDate>today)return bad('Use the actual controller decision date between referral and today.');
        fields={lossId:prior.lossId,position:prior.position,exposureCents:prior.exposureCents,owner:prior.owner,routedDate:prior.routedDate,dueDate:prior.dueDate,target:lossPin(prior),reviewDate:cmd.reviewDate,treatment:cmd.treatment};
      }
      if(cmd.evidence.kind==='job_document')requireGrant(now,'documents:read',job.branchId);await verifyPrivateEvidence(c,jobId,cmd.evidence,true);
      const e:V={id:eventId,jobId,branchId:job.branchId,customerId:job.customerId,cutoff,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,actor:now.subject,createdAt:new Date().toISOString(),
        action:cmd.action,...fields,reason:cmd.reason,evidence:cmd.evidence,financialEffect:'none'},sha256=proposalHash(e);
      await c.query('INSERT INTO '+lossTable+'(tenant_id,entity_id,branch_id,job_id,customer_id,cutoff,id,revision,previous_revision,previous_sha256,actor,loss_id,price_revision,price_sha256,forecast_revision,forecast_sha256,document_version_id,event,event_sha256,request_key,request_sha256) '+
        'VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)',[now.tenantId,now.entityId,job.branchId,jobId,job.customerId,cutoff,e.id,e.revision,head?.event.revision??null,e.previousSha256,
          now.subject,e.lossId,e.position.price.revision,e.position.price.sha256,e.position.forecast.revision,e.position.forecast.sha256,cmd.evidence.versionId??null,e,sha256,key,hash]);
      return {event:{...e,sha256},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
