import type {Pool} from 'pg';
import {withScope} from '../db/scope.js';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {collectionJobAccess} from './collection-job-journal.js';
import {nativeInvoice} from './collection-native-invoices.js';
import {disputeHistory} from './collection-payer-disputes.js';
export async function invoiceReminderHolds(pool:Pool,ctx:RequestContext,jobId:string,invoiceId:string,version:string,customer:string){
 return withScope(pool,ctx,async c=>{
  const {job}=await collectionJobAccess(c,ctx,jobId);if(job.customerId!==customer)throw new ApiError('NOT_FOUND',404,'Invoice customer unavailable.');
  await nativeInvoice(c,job,{kind:'roofus',invoiceId,invoiceVersionId:version},true);
  const rows=await c.query(`SELECT record_id FROM roof_ops.collection_dispute_event
     WHERE job_id=$1 AND customer_id=$2 AND revision=1 AND event#>>'{data,invoice,source,kind}'='roofus'
       AND event#>>'{data,invoice,source,invoiceId}'=$3 ORDER BY record_id`,[jobId,customer,invoiceId]);
  const holds=[];for(const r of rows.rows){const {dispute:d}=await disputeHistory(c,job,r.record_id);
    if(d.status==='open')holds.push({id:d.disputeId,reason:d.reason,nextDate:d.followups?.current?.dueDate??null});}
  return {jobId,invoiceId,version,customer,holds};
 },true);
}