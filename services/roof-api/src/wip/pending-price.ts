import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {id,type V} from '../claims/amendment-base.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {claimPendingPriceChanges} from './claim-pending-price-changes.js';
import {pendingChangeHistory,pendingChangeTable,pendingDay,pendingVisible} from './pending-changes.js';
import {accountingCutoff,assignmentHistory,jobWorkpaperMaps} from './policy-assignments.js';
import {bridgeVisibility,priceHistory} from './price-bridge.js';
import {changeVisible,jobChangeHistories} from './signed-changes.js';
import {signedJobAccess} from './signed-job-base.js';

export function registerPendingPrice(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/jobs/:jobId/wip-workpaper/price-bridges/:cutoff/pending',{preHandler:guard},async(req,reply)=>{
    const ctx=context(req),p=req.params as V,jobId=id(p.jobId),cutoff=accountingCutoff(p.cutoff);exact(req.query as V,[]);
    const result=await withScope(pool,ctx,async c=>{
      const {now,job}=await signedJobAccess(c,ctx,jobId);requireGrant(now,'finance:read',job.branchId);
      const native=await claimPendingPriceChanges(c,now,job,cutoff),items:V[]=[...native.items];
      const ids=(await c.query('SELECT change_id FROM '+pendingChangeTable+' WHERE job_id=$1 AND revision=1 ORDER BY change_id',[jobId])).rows;
      for(const row of ids){
        const h=await pendingChangeHistory(c,job,row.change_id),e=h.filter(r=>pendingDay(r.event)<=cutoff).at(-1)?.event;
        if(!e||e.status!=='open'||!pendingVisible(now,e))continue;
        items.push({id:e.id,changeId:e.changeId,sourceKind:e.data.kind==='disputed_change'?'disputed_change':'direct_pending_supplement',reference:e.data.reference,status:e.status,
          amountCents:e.data.amountCents,asOfDate:e.data.observedDate,revision:e.revision,sha256:e.sha256,apiPath:'/v1/jobs/'+jobId+'/wip-workpaper/pending-changes/'+e.changeId+'/revisions/'+e.revision,jobId,customerId:job.customerId});
      }
      for(const h of (await jobChangeHistories(c,job)).values()){
        const current=h.filter(r=>(r.event.status==='pending'?r.event.data.signedDate:calendarDay(r.event.createdAt,'America/Chicago'))<=cutoff).at(-1);
        if(!current||current.event.status!=='pending'||!changeVisible(now,current))continue;
        const e=current.event;
        // The price bridge can reproduce a confirmed retroactive signature learned after cutoff.
        // Do not show its exact pending observation again as outstanding beside that confirmed amount.
        if(h.some(r=>r.event.status==='verified'&&r.event.review.proposed.sha256===e.sha256&&r.event.data.effectiveDate<=cutoff))continue;
        items.push({id:e.id,changeId:e.changeId,sourceKind:'signed_change_awaiting_review',reference:e.data.reference,status:'pending',amountCents:e.data.amountCents,
          asOfDate:e.data.signedDate,revision:e.revision,sha256:e.sha256,apiPath:'/v1/jobs/'+jobId+'/wip-workpaper/signed-changes/'+e.changeId+'/revisions/'+e.revision,jobId,customerId:job.customerId});
      }
      items.sort((a,b)=>a.asOfDate<b.asOfDate?-1:a.asOfDate>b.asOfDate?1:a.id<b.id?-1:a.id>b.id?1:0);
      const {maps}=await jobWorkpaperMaps(c,jobId),assignments=await assignmentHistory(c,job,cutoff,maps),bridge=(await priceHistory(c,job,cutoff,assignments)).at(-1);
      const summary=bridge?bridgeVisibility(now,bridge).summary:null;
      return {jobId,cutoff,accepted:summary?{...summary,apiPath:'/v1/jobs/'+jobId+'/wip-workpaper/price-bridges/'+cutoff+'/revisions/'+summary.revision}:null,items,claimScope:native.scope,
        jobScope:now.grants.includes('documents:read')?'available':'restricted',financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
}
