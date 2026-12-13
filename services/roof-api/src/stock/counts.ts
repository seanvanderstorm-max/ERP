import {randomUUID} from 'node:crypto';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {bad,id,type V} from '../claims/amendment-base.js';
import {requestKey} from '../claims/customer-amendments.js';
import {pageLimit} from '../claim-collections/collection-job-journal.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {registerStockVariances} from './variances.js';
import {registerRecountQueue} from './recount-queue.js';
import {registerInventoryOperations} from './operations/routes.js';
import {conflict,countCommand,countDay,countHistory,countIdentity,countQuantities,countReview,countTable,countWrite,missing,stockBranch} from './count-journal.js';
function revision(v:unknown){
  if(typeof v!=='string'||!/^[1-9]\d{0,9}$/.test(v)||Number(v)>2147483647)return bad('Choose a positive count revision.');
  return Number(v);
}
function acceptedAt(events:V[],cutoff:string):V|null{
  let accepted:V|null=null;
  for(const event of events){
    if(event.status==='accepted'&&event.data.countDate<=cutoff&&(!accepted||event.data.countDate>=accepted.data.countDate))accepted=event;
  }
  return accepted;
}
export function registerStockCounts(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  registerStockVariances(app,pool,guard,context);
  registerRecountQueue(app,pool,guard,context);
  registerInventoryOperations(app,pool,guard,context);
  const path='/v1/branches/:branchId/stock-counts',opts={preHandler:guard};
  app.get(path,opts,async(req,reply)=>{
    const branchId=id((req.params as V).branchId),q=req.query as V;exact(q,['cutoff','afterId','limit'],['cutoff']);
    const cutoff=countDay(q.cutoff),after=q.afterId===undefined?null:id(q.afterId),limit=pageLimit(q.limit);
    const data=await withScope(pool,context(req),async c=>{
      const now=await stockBranch(c,context(req),branchId);
      const {rows}=await c.query('SELECT DISTINCT stock_id FROM '+countTable+
        ' WHERE branch_id=$1 AND count_date<=$2::date AND ($3::uuid IS NULL OR stock_id>$3) ORDER BY stock_id LIMIT $4',[branchId,cutoff,after,limit+1]);
      const items:V[]=[];
      for(const r of rows.slice(0,limit)){
        const eligible=(await countHistory(c,branchId,r.stock_id)).map(v=>v.event).filter(e=>e.data.countDate<=cutoff);
        // A newly submitted correction can require review even when its physical count is older.
        const accepted=acceptedAt(eligible,cutoff);
        items.push({stockId:r.stock_id,latest:eligible.at(-1),accepted});
      }
      return {branchId,cutoff,items,nextAfterId:rows.length>limit?items.at(-1)!.stockId:null,canRecord:now.grants.includes(countWrite),financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(data);
  });
  for(const suffix of ['/:stockId','/:stockId/revisions/:revision'])app.get(path+suffix,opts,async(req,reply)=>{
    const p=req.params as V,q=req.query as V,branchId=id(p.branchId),stockId=id(p.stockId);
    const through=p.revision===undefined?undefined:revision(p.revision);exact(q,through===undefined?['beforeRevision','cutoff']:[],[]);
    const cutoff=q.cutoff===undefined?calendarDay(new Date().toISOString(),'America/Chicago'):countDay(q.cutoff);
    const before=q.beforeRevision===undefined?undefined:revision(q.beforeRevision);
    const result=await withScope(pool,context(req),async c=>{
      const now=await stockBranch(c,context(req),branchId),history=await countHistory(c,branchId,stockId,through),latest=history.at(-1)?.event;
      if(!latest||through!==undefined&&latest.revision!==through)return missing();
      if(through!==undefined)return {event:latest};
      const rows=history.filter(r=>before===undefined||r.event.revision<before).reverse(),items=rows.slice(0,25).map(r=>r.event),pending=latest.status==='pending';
      return {latest,accepted:acceptedAt(history.map(r=>r.event),cutoff),cutoff,items,nextBeforeRevision:rows.length>25?items.at(-1)!.revision:null,canRecord:!pending&&now.grants.includes(countWrite),
        canReview:pending&&latest.actor!==now.subject&&now.grants.includes(countReview),financialEffect:'none'};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  for(const suffix of ['','/:stockId'])app.post(path+suffix,opts,async(req,reply)=>{
    const p=req.params as V,branchId=id(p.branchId),stockId=p.stockId===undefined?null:id(p.stockId),key=requestKey(req);
    exact(req.query as V,[]);const cmd=countCommand(req.body as V),record=cmd.action==='record_count';
    if(!stockId&&(!record||cmd.expectedRevision!==0)||stockId&&cmd.expectedRevision===0)return bad('Select an existing stock key for a recount or decision.');
    if(record)countDay(cmd.data.countDate);
    const requestSha256=proposalHash({branchId,stockId,...cmd});
    const result=await withScope(pool,context(req),async c=>{
      const now=await stockBranch(c,context(req),branchId,record?countWrite:countReview);
      // The branch lock keeps simultaneous first counts of the same shelf identity on one history.
      await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['stock-count',now.tenantId,now.entityId,branchId])]);
      const used=(await c.query('SELECT id,branch_id,stock_id,revision,request_sha256 FROM '+countTable+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
      if(used){
        if(used.branch_id!==branchId||used.request_sha256!==requestSha256)return conflict('This request key belongs to a different count or review.');
        const saved=(await countHistory(c,branchId,used.stock_id,used.revision)).at(-1)!.event;
        return {event:saved,replayed:true};
      }
      const history=stockId?await countHistory(c,branchId,stockId):[],prior=history.at(-1)?.event;
      if(stockId&&!prior)return missing();
      if(cmd.expectedRevision!==(prior?.revision??0)||cmd.expectedSha256!==(prior?.sha256??null))return conflict('This count changed. Open its current edition.');
      const data=record?cmd.data:prior!.data,keyHash=countIdentity(data);
      if(record){
        if(prior?.status==='pending')return conflict('Review the pending count before submitting another.');
        if(prior&&countIdentity(prior.data)!==keyHash)return conflict('Keep the same item, unit, location and bin for this stock key.');
        if(!prior&&(await c.query('SELECT 1 FROM '+countTable+' WHERE branch_id=$1 AND key_sha256=$2 AND revision=1',[branchId,keyHash])).rowCount)
          return conflict('This stock key already exists. Open it to record another count.');
      }else{
        if(prior!.status!=='pending')return conflict('Select the current pending count.');
        if(prior!.actor===now.subject)throw new ApiError('SEPARATE_REVIEWER_REQUIRED',403,'A different person must review this count.');
      }
      const eventId=randomUUID(),e={id:eventId,stockId:stockId??eventId,branchId,revision:cmd.expectedRevision+1,previousSha256:cmd.expectedSha256,
        actor:now.subject,createdAt:new Date().toISOString(),status:record?'pending':cmd.decision==='accept'?'accepted':'returned',action:cmd.action,data,
        quantities:countQuantities(data),reason:cmd.reason,financialEffect:'none'},sha256=proposalHash(e);
      await c.query('INSERT INTO '+countTable+'(tenant_id,entity_id,branch_id,stock_id,id,revision,key_sha256,count_date,actor,previous_revision,'+
        'previous_sha256,event,event_sha256,request_key,request_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)',
        [now.tenantId,now.entityId,branchId,e.stockId,e.id,e.revision,keyHash,data.countDate,now.subject,prior?.revision??null,e.previousSha256,e,sha256,key,requestSha256]);
      return {event:{...e,sha256},replayed:false};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
