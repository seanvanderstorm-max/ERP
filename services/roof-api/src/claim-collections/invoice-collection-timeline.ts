import type {Pool} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {collectionJobAccess,invoiceTable,disputeTable,promiseTable,journalRows} from './collection-job-journal.js';
import {nativeInvoice} from './collection-native-invoices.js';
import {exact} from '../estimates/calculation.js';

const tables={payer:invoiceTable,dispute:disputeTable,promise:promiseTable} as const;
export async function invoiceCollectionTimeline(pool:Pool,ctx:RequestContext,jobId:string,invoiceId:string,q:Record<string,unknown>){
 exact(q,['version','customer','afterAt','afterId','afterKind'],['version','customer']);
 if([jobId,invoiceId,q.version,q.customer].some(v=>typeof v!=='string'||!uuidPattern.test(v)))throw new ApiError('INVALID_REQUEST',400,'Choose an exact invoice and customer');
 const more=q.afterAt!==undefined||q.afterId!==undefined||q.afterKind!==undefined;
 if(more&&(typeof q.afterAt!=='string'||!Number.isFinite(Date.parse(q.afterAt))||new Date(q.afterAt).toISOString()!==q.afterAt||
    typeof q.afterId!=='string'||!uuidPattern.test(q.afterId)||typeof q.afterKind!=='string'||!Object.hasOwn(tables,q.afterKind)))throw new ApiError('INVALID_REQUEST',400,'Use a complete collection history cursor');
 return withScope(pool,ctx,async c=>{
   const {job}=await collectionJobAccess(c,ctx,jobId);
   if(job.customerId!==q.customer)throw new ApiError('NOT_FOUND',404,'The invoice customer is unavailable');
   const invoice=await nativeInvoice(c,job,{kind:'roofus',invoiceId,invoiceVersionId:q.version},true);
   const sql=`WITH payers AS MATERIALIZED (
    SELECT record_id FROM roof_ops.collection_invoice_payer_event WHERE job_id=$1 AND customer_id=$2 AND revision=1
      AND event#>>'{data,source,kind}'='roofus' AND event#>>'{data,source,invoiceId}'=$3 AND event#>>'{data,source,invoiceVersionId}'=$4
   ), events AS (
    SELECT 'payer' AS kind,p.id,p.record_id,p.event FROM roof_ops.collection_invoice_payer_event p WHERE p.job_id=$1 AND p.customer_id=$2 AND p.record_id IN (SELECT record_id FROM payers)
    UNION ALL SELECT 'dispute',d.id,d.record_id,d.event FROM roof_ops.collection_dispute_event d WHERE d.job_id=$1 AND d.customer_id=$2 AND EXISTS(
      SELECT 1 FROM roof_ops.collection_dispute_event opened JOIN payers p ON p.record_id::text=opened.event#>>'{data,invoice,sourceId}'
      WHERE opened.job_id=$1 AND opened.record_id=d.record_id AND opened.revision=1)
    UNION ALL SELECT 'promise',m.id,m.record_id,m.event FROM roof_ops.collection_promise_event m WHERE m.job_id=$1 AND m.customer_id=$2 AND EXISTS(
      SELECT 1 FROM roof_ops.collection_promise_event opened JOIN payers p ON p.record_id::text=opened.event#>>'{data,invoice,sourceId}'
      WHERE opened.job_id=$1 AND opened.record_id=m.record_id AND opened.revision=1)
   ) SELECT kind,id,record_id FROM events WHERE $5::text IS NULL OR (event->>'createdAt',id,kind)<($5,$6::uuid,$7::text)
   ORDER BY event->>'createdAt' DESC,id DESC,kind DESC LIMIT 26`;
   const rows=(await c.query(sql,[jobId,job.customerId,invoiceId,q.version,q.afterAt??null,q.afterId??null,q.afterKind??null])).rows;
   const verified=new Map<string,Awaited<ReturnType<typeof journalRows>>>(),events=[];
   for(const row of rows.slice(0,25)){
     const kind=row.kind as keyof typeof tables,key=kind+row.record_id;
     if(!verified.has(key))verified.set(key,await journalRows(c,tables[kind],job,row.record_id));
     const e=verified.get(key)!.find(r=>r.id===row.id);
     if(!e)throw new ApiError('COLLECTION_INTEGRITY',503,'Collection history edition unavailable');
     events.push({kind,id:e.id,recordId:row.record_id,revision:e.revision,action:e.action,actor:e.actor,at:e.createdAt});
   }
   const last=events.at(-1);
   return {invoiceId,version:q.version,customerId:job.customerId,jobId,reference:invoice.invoiceReference,events,
      next:rows.length>25&&last?{afterAt:last.at,afterId:last.id,afterKind:last.kind}:null};
 },true);
}
