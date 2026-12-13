import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient,QueryResult} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {bad,id,wording,type V} from '../claims/amendment-base.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {mapRow} from '../records/repository.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {claimCollectionQueueSources} from './claim-collection-queue-sources.js';
import {collectionDue} from './collection-due.js';
import {collectionCursor,encodeCollectionCursor} from './collection-queue-cursor.js';
import {collectionBranchAccess,disputeTable,pageLimit,promiseTable} from './collection-job-journal.js';
import {disputeHistory} from './collection-payer-disputes.js';
import {promiseHistory} from './collection-promises.js';
import {disputeResolutionView} from './dispute-resolutions.js';
import {checklistZone} from './mortgage-checklist.js';
import {payeeKey,sourceDay} from './mortgage-endorsements.js';
import {weeklyCollections} from './weekly-collections.js';
import {fulfillmentView} from './promise-fulfillment.js';

const kinds=['dispute','promise','mortgage_case','depreciation'],statuses=['due_or_overdue','due_today','overdue','upcoming','all'];
const sourceTables:Record<string,[string,string]>={
  dispute:[disputeTable,"action='assign_followup'"],promise:[promiseTable,'revision=1'],
  mortgage_case:['roof_ops.mortgage_case_event','revision=1'],depreciation:['roof_ops.claim_depreciation_event','revision=1']
};
const sortKey=(r:V)=>[r.dueDate,r.kind,r.jobId,r.recordId,r.actionId].join('|');
async function* candidateJobs(c:PoolClient,branchId:string,selected:string[]){
  const subqueries=selected.map(k=>{const [table,where]=sourceTables[k]!;return 'SELECT job_id FROM '+table+' WHERE branch_id=$1 AND '+where;});
  let after:string|null=null;
  for(;;){
    const page:QueryResult=await c.query('SELECT j.* FROM roof_ops.job j WHERE j.branch_id=$1 AND j.state<>\'archived\' AND j.id IN ('+subqueries.join(' UNION ')+
      ') AND ($2::uuid IS NULL OR j.id>$2) ORDER BY j.id LIMIT 64',[branchId,after]);
    for(const row of page.rows)yield mapRow(row) as V;
    if(page.rows.length<64)return;after=page.rows.at(-1)!.id;
  }
}
async function* jobSources(c:PoolClient,job:V,kind:'promise'|'dispute'){
  const [table,where]=sourceTables[kind]!,base='/v1/jobs/'+job.id+'/collection-'+(kind==='dispute'?'disputes':'promises')+'/';
  let after:string|null=null;
  for(;;){
    const page:QueryResult=await c.query('SELECT DISTINCT record_id FROM '+table+' WHERE job_id=$1 AND '+where+
      ' AND ($2::uuid IS NULL OR record_id>$2) ORDER BY record_id LIMIT 64',[job.id,after]);
    for(const row of page.rows){
      const recordId=row.record_id,common={kind,recordId,actionId:recordId,claimId:null,apiPath:base+recordId};
      if(kind==='dispute'){
        const {dispute:d}=await disputeHistory(c,job,recordId),f=d.followups?.current;
        if(d.status==='open'&&f)yield {...common,actionKind:'dispute_followup',source:f.event,dueDate:f.dueDate,ownerName:f.ownerName,title:f.nextAction,
          sourceReference:d.evidence.reference??d.invoice.invoiceReference,amountCents:disputeResolutionView(d).remainingCents};
      }else{
        const {promise:p,linkedDispute}=await promiseHistory(c,job,recordId);
        if(p.status==='active')yield {...common,actionKind:'promise_due',source:p.current.event,dueDate:p.current.expectedDate,ownerName:linkedDispute?.followups?.current?.ownerName??null,
          title:p.current.promisedBy,sourceReference:p.current.sourceReference,promisedCents:p.current.promisedCents,matchedCents:fulfillmentView(p).matchedCents,amountCents:fulfillmentView(p).remainingCents};
      }
    }
    if(page.rows.length<64)return;after=page.rows.at(-1)!.record_id;
  }
}
export function registerCollectionQueue(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/collections/weekly-review',{preHandler:guard},async(request,reply)=>{
    const q=request.query as V;exact(q,['branchId','end']);return reply.header('Cache-Control','private, no-store').send(await weeklyCollections(pool,context(request),id(q.branchId),sourceDay(q.end)));
  });
  app.get('/v1/collections/follow-up-queue',{preHandler:guard},async(request,reply)=>{
    const q=request.query as V;exact(q,['branchId','asOfDate','status','kind','owner','limit','after'],['branchId']);
    const branchId=id(q.branchId),asOfDate=q.asOfDate===undefined?calendarDay(new Date().toISOString(),checklistZone):sourceDay(q.asOfDate);
    const kind=q.kind??'all',status=q.status??'due_or_overdue',owner=q.owner===undefined?null:wording(q.owner,200,'an owner name'),limit=pageLimit(q.limit);
    if(!statuses.includes(status)||kind!=='all'&&!kinds.includes(kind))return bad('Choose an available collection status and source type.');
    const ctx=context(request);
    const result=await withScope(pool,ctx,async c=>{
      const now=await collectionBranchAccess(c,ctx,branchId);
      const availableKinds=kinds.filter(k=>now.grants.includes(k==='dispute'||k==='promise'?'billing:read':'claims:read'));
      const selected=kind==='all'?availableKinds:availableKinds.filter(k=>k===kind);
      if(!selected.length)throw new ApiError('FORBIDDEN',403,'Permission to read this collection source is required.');
      const filters={branchId,asOfDate,status,kind,owner,availableKinds},scope=proposalHash(filters),after=collectionCursor(q.after,scope,kinds)?.join('|');
      const page:{key:string;item:V}[]=[],ownerSearch=owner&&payeeKey(owner);
      for await(const job of candidateJobs(c,branchId,selected)){
        const add=(row:V)=>{
          if(!selected.includes(row.kind)||ownerSearch&&(!row.ownerName||!payeeKey(row.ownerName).includes(ownerSearch)))return;
          const due=collectionDue(row.dueDate,asOfDate);
          if(status==='due_or_overdue'?due.status==='upcoming':status!=='all'&&due.status!==status)return;
          const apiPath=row.apiPath??('/v1/claims/'+row.claimId+(row.kind==='mortgage_case'?'/held-checks/'+row.recordId+'/mortgage-case':'/depreciation-file'));
          const item={...row,apiPath,jobId:job.id,jobName:job.name,jobNumber:job.number,...due},key=sortKey(item);
          if(after&&key<=after||page.length>limit&&key>=page[limit]!.key)return;
          const pos=page.findIndex(p=>p.key>key);page.splice(pos<0?page.length:pos,0,{key,item});if(page.length>limit+1)page.pop();
        };
        for(const k of selected){if(k==='promise'||k==='dispute')for await(const row of jobSources(c,job,k))add(row);}
        if(selected.includes('mortgage_case')||selected.includes('depreciation'))for(const row of await claimCollectionQueueSources(c,now,job,asOfDate))add(row);
      }
      const hasMore=page.length>limit,entries=page.slice(0,limit),last=entries.at(-1);
      const nextCursor=hasMore&&last?encodeCollectionCursor(scope,last.key.split('|')):null;
      return {...filters,items:entries.map(r=>r.item),nextCursor,financialEffect:'none'};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
}
