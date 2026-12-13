import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {uuidPattern} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {consumedQuantities,materialReceiptAccess} from '../material-receipts/service.js';
import {quantity,quantityText} from '../material-receipts/calculation.js';
import {issueRow} from './issuance.js';
import {mapRow} from '../records/repository.js';
import {effectiveProduction,productionAccess} from '../production/service.js';
import {acceptedReceipt,caseAccess,effectiveCase} from '../delivery-resolution/service.js';
import {purchaseOrderNumbers} from './po-numbers.js';

export async function jobDeliveries(pool:Pool,ctx:RequestContext,jobId:string,day:string,cursor?:string){
  materialReceiptAccess(ctx);
  if(!uuidPattern.test(jobId)||cursor!==undefined&&!uuidPattern.test(cursor)||typeof day!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day))||new Date(day).toISOString().slice(0,10)!==day)
    throw new ApiError('INVALID_REQUEST',400,'Select a job, date and valid page');
  return withScope(pool,ctx,async c=>{
    const job=(await c.query(`SELECT j.id,j.number FROM roof_ops.job j JOIN roof_ops.branch b
      ON (j.tenant_id,j.entity_id,j.branch_id)=(b.tenant_id,b.entity_id,b.id)
      WHERE j.id=$1 AND j.branch_id=ANY($2::uuid[]) AND b.disabled_at IS NULL`,[jobId,ctx.branchIds])).rows[0];
    if(!job)throw new ApiError('NOT_FOUND',404,'Job unavailable');
    const issues=(await c.query(`SELECT i.id,i.purchase_id,i.payload->'document' AS document
      FROM roof_ops.purchase_issue i JOIN roof_ops.purchase_record p ON (i.tenant_id,i.entity_id,i.purchase_id)=(p.tenant_id,p.entity_id,p.id)
      WHERE p.job_id=$1 AND i.branch_id=ANY($2::uuid[]) AND i.state IN ('sent','acknowledged')
        AND i.purchase_revision=p.revision AND ($3::uuid IS NULL OR i.id>$3) AND EXISTS(
          SELECT 1 FROM roof_ops.purchase_delivery_promise w WHERE w.issue_id=i.id)
      ORDER BY i.id LIMIT 26`,[jobId,ctx.branchIds,cursor??null])).rows;
    const page=issues.slice(0,25),numbers=await purchaseOrderNumbers(c,page.map(i=>i.purchase_id));
    const records=[];
    for(const issue of page){
      const windows=(await c.query(`SELECT line_key,sum(promised_quantity)::text AS promised,
        max(window_end)::text AS last_due FROM (
          SELECT DISTINCT ON (id) id,line_key,promised_quantity,window_end
          FROM roof_ops.purchase_delivery_promise WHERE issue_id=$1 ORDER BY id,revision DESC
        ) current_windows WHERE window_end<$2::date GROUP BY line_key`,[issue.id,day])).rows;
      const received=await consumedQuantities(c,issue.id);
      for(const window of windows){
        const line=issue.document.lines.find((l:{key:string})=>l.key===window.line_key);
        if(!line)throw new ApiError('PURCHASE_INTEGRITY',503,'A promised material is missing from its issued order');
        const due=quantity(window.promised),retained=quantity(received[line.key]??'0');
        if(due<=retained)continue;
        records.push({issueId:issue.id,purchaseId:issue.purchase_id,purchaseOrderNumber:numbers.get(issue.purchase_id),vendor:issue.document.vendor.name,
          label:line.label,lineKey:line.key,unit:line.unit,lastDue:window.last_due,due:quantityText(due),retained:quantityText(retained),overdue:quantityText(due-retained)});
      }
    }
    return {jobNumber:job.number,day,records,nextCursor:issues.length>25?page.at(-1)!.id:null};
  },true);
}

export async function orderLineBalances(pool:Pool,ctx:RequestContext,issueId:string){
  caseAccess(ctx);
  return withScope(pool,ctx,async c=>{
    const issue=await issueRow(c,ctx,issueId);
    if(issue.state!=='acknowledged')throw new ApiError('SOURCE_UNAVAILABLE',409,'Choose an acknowledged order');
    const received=await consumedQuantities(c,issue.id);
    const cases=(await c.query(`SELECT d.* FROM roof_ops.delivery_case d JOIN roof_ops.material_receipt r
      ON (d.tenant_id,d.entity_id,d.receipt_id)=(r.tenant_id,r.entity_id,r.id) WHERE r.issue_id=$1
        AND d.effective_revision IS NOT NULL ORDER BY d.id`,[issue.id])).rows;
    const returns=new Map<string,{dispatched:bigint;acknowledged:bigint}>();
    const shortages:{caseId:string;title:string;lineKey:string;remedy:string;resolved:string;receiptId:string;revision:number}[]=[];
    for(const row of cases){
      const evidence=await effectiveCase(c,mapRow(row));
      if(evidence?.data.remedy==='return'&&evidence.discrepancy.lineKey&&evidence.discrepancy.kind==='damaged'){
        const key=evidence.discrepancy.lineKey,previous=returns.get(key)??{dispatched:0n,acknowledged:0n};
        previous.dispatched+=quantity(evidence.data.dispatchedQuantity);previous.acknowledged+=quantity(evidence.data.supplierReceivedQuantity);returns.set(key,previous);
      }
      if(evidence?.discrepancy.kind==='short_delivery'&&quantity(evidence.data.resolvedQuantity)>0n)shortages.push({caseId:row.id,title:evidence.data.title,lineKey:evidence.discrepancy.lineKey,
        remedy:evidence.data.remedy,resolved:evidence.data.resolvedQuantity,receiptId:evidence.receiptId,revision:evidence.revision});
    }
    const lines=issue.payload.document.lines.map((line:{key:string;label:string;quantity:string;unit:string})=>{
      const delivered=quantity(received[line.key]??'0'),ordered=quantity(line.quantity);
      if(delivered>ordered)throw new ApiError('MATERIAL_RECEIPT_INTEGRITY',503,'Accepted deliveries exceed the ordered quantity');
      const returned=returns.get(line.key)??{dispatched:0n,acknowledged:0n};
      if(returned.dispatched>delivered||returned.acknowledged>returned.dispatched)throw new ApiError('MATERIAL_RECEIPT_INTEGRITY',503,'Reviewed returns exceed retained or dispatched units');
      return {dispatched:quantityText(returned.dispatched),supplierReceived:quantityText(returned.acknowledged),atJobAfterReturns:quantityText(delivered-returned.dispatched),key:line.key,label:line.label,unit:line.unit,ordered:quantityText(ordered),retained:quantityText(delivered),unreceived:quantityText(ordered-delivered),shortages:shortages.filter(s=>s.lineKey===line.key)};
    });
    const numbers=await purchaseOrderNumbers(c,[issue.purchaseId]);
    const receipts=(await c.query('SELECT id FROM roof_ops.material_receipt WHERE issue_id=$1 AND effective_revision IS NOT NULL ORDER BY id',[issue.id])).rows;
    const slips=[];for(const row of receipts){
      const {snapshot}=await acceptedReceipt(c,ctx,row.id);
      slips.push({id:row.id,revision:snapshot.revision,reference:snapshot.data.packingSlipRef,deliveredOn:snapshot.data.deliveredOn});
    }
    return {issueId:issue.id,purchaseRevision:issue.purchaseRevision,purchaseOrderNumber:numbers.get(issue.purchaseId),jobNumber:issue.payload.document.jobNumber,lines,slips};
  },true);
}

export async function affectedBookings(pool:Pool,ctx:RequestContext,issueId:string){
  productionAccess(ctx);materialReceiptAccess(ctx);
  return withScope(pool,ctx,async c=>{
    const issue=await issueRow(c,ctx,issueId),jobId=issue.purchaseSnapshot.jobId;
    const rows=(await c.query(`SELECT p.* FROM roof_ops.production_record p WHERE p.job_id=$1 AND p.branch_id=$2
      AND p.kind='plan' AND p.effective_revision IS NOT NULL ORDER BY p.id`,[jobId,issue.branchId])).rows;
    const receipts=new Set((await c.query('SELECT id FROM roof_ops.material_receipt WHERE issue_id=$1 AND effective_revision IS NOT NULL',[issue.id])).rows.map(r=>r.id));
    const records=[];
    for(const raw of rows){
      const plan=await effectiveProduction(c,mapRow(raw));
      if(!plan||plan.state!=='approved')continue;
      for(const requirement of plan.readiness.materials){
        if(!receipts.has(requirement.receiptId))continue;
        const receipt=await acceptedReceipt(c,ctx,requirement.receiptId);
        if(receipt.versionId===requirement.versionId)continue;
        const line=receipt.snapshot.calculation.lines.find((l:{key:string})=>l.key===requirement.lineKey);
        const usable=line?.received??'0';
        if(quantity(usable)>=quantity(requirement.quantity))continue;
        records.push({planId:plan.id,title:plan.data.title,revision:plan.revision,crewId:plan.crewId,intervals:plan.data.intervals,
          zone:plan.data.timeZone,receiptId:requirement.receiptId,material:requirement.label,
          unit:requirement.unit,required:requirement.quantity,approvedUsable:requirement.usableObserved,currentUsable:usable});
      }
    }
    return {records};
  },true);
}
