import type {Pool,QueryResult} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {mapRow} from '../records/repository.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {ApiError} from '../domain/errors.js';
import type {V} from '../claims/amendment-base.js';
import {collectionBranchAccess,promiseTable,disputeTable} from './collection-job-journal.js';
import {promiseHistory,promiseTransition} from './collection-promises.js';
import {disputeHistory,disputeTransition} from './collection-payer-disputes.js';
import {fulfillmentView} from './promise-fulfillment.js';
import {checklistZone} from './mortgage-checklist.js';
export async function weeklyCollections(pool:Pool,ctx:RequestContext,branchId:string,end:string){
 if(end>calendarDay(new Date().toISOString(),checklistZone))throw new ApiError('INVALID_REQUEST',400,'Select a completed or current week.');
 const start=new Date(Date.parse(end+'T12:00:00Z')-6*86400000).toISOString().slice(0,10);
 return withScope(pool,ctx,async c=>{
  const member=await collectionBranchAccess(c,ctx,branchId);requireGrant(member,'billing:read',branchId);
  let opening=0n,added=0n,adjusted=0n,settled=0n,closing=0n,openPromises=0,openDisputes=0,openedDisputes=0,closedDisputes=0;
  for(const kind of ['promise','dispute']){
   let after:string|null=null;const table=kind==='promise'?promiseTable:disputeTable;
   for(;;){
    const page:QueryResult=await c.query('SELECT e.record_id,j.* FROM '+table+' e JOIN roof_ops.job j ON j.id=e.job_id AND j.branch_id=e.branch_id WHERE e.revision=1 AND e.branch_id=$1 AND ($2::uuid IS NULL OR e.record_id>$2) ORDER BY e.record_id LIMIT 128',[branchId,after]);
    for(const row of page.rows){
     const job=mapRow(row) as V,events=kind==='promise'?(await promiseHistory(c,job,row.record_id)).events:(await disputeHistory(c,job,row.record_id)).events;
     let head:V|null=null,balance=0n;
     for(const e of events){
      const day=calendarDay(e.createdAt,checklistZone);if(day>end)break;
      if(kind==='promise'){
       head=promiseTransition(e,head);const next=BigInt(fulfillmentView(head).remainingCents),delta=next-balance;balance=next;
       if(day<start)opening+=delta;else if(e.action==='record')added+=delta;else if(['match_promise_receipt','void_promise_match'].includes(e.action))settled-=delta;else adjusted+=delta;
      }else{
       const wasOpen:boolean=head?.status==='open';head=disputeTransition(e,head);
       if(day>=start){if(!wasOpen&&head.status==='open')openedDisputes++;if(wasOpen&&head.status!=='open')closedDisputes++;}
      }
     }
     if(kind==='promise'){closing+=balance;if(head?.status==='active')openPromises++;}else if(head?.status==='open')openDisputes++;
    }
    if(page.rows.length<128)break;after=page.rows.at(-1)!.record_id;
   }
  }
  return {branchId,start,end,openingCents:String(opening),addedCents:String(added),adjustedCents:String(adjusted),settledCents:String(settled),closingCents:String(closing),openPromises,openDisputes,openedDisputes,closedDisputes};
 },true);
}