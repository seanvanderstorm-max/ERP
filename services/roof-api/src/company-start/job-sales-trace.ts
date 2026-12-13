import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {requireGrant} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {cashMember} from '../cash/service.js';
import {scopedInvoicePayerSplit} from '../cash/payer-split.js';
import {retainedSource} from '../contracts/service.js';
import {proposalHash} from '../proposals/presentation.js';
export async function jobSalesTrace(pool:Pool,ctx:RequestContext,jobId:string){
 return withScope(pool,ctx,async c=>{const now=await cashMember(c,ctx,'cash:read');for(const g of ['leads:read','deliveries:read','proposals:read','estimates:read','inspections:read','properties:read'])requireGrant(now,g);
 const job=(await c.query('SELECT id,branch_id,number FROM roof_ops.job WHERE id=$1 AND branch_id=ANY($2::uuid[])',[jobId,now.branchIds])).rows[0];if(!job)throw new ApiError('NOT_FOUND',404,'Job not found.');
 const conversion=(await c.query('SELECT * FROM roof_ops.contract_conversion WHERE job_id=$1',[jobId])).rows[0];const stages=[];let rehearsal=false;
 if(conversion){const v=(await c.query('SELECT * FROM roof_ops.contract_version WHERE contract_id=$1 AND number=$2',[conversion.contract_id,conversion.contract_revision])).rows[0],s=v?.snapshot;
 if(!s||s.state!=='accepted'||proposalHash(s)!==v.snapshot_sha256||proposalHash(conversion.snapshot)!==conversion.snapshot_sha256||conversion.snapshot.job.id!==jobId)throw new ApiError('TRACE_INTEGRITY',503,'The accepted contract conversion could not be verified.');
 const pinned=await retainedSource(c,s.sourceSnapshot.delivery),e=pinned.source.estimate;rehearsal=s.mode==='synthetic';
 stages.push({stage:'Lead',id:s.leadId},{stage:'Inspection',id:e.inspectionId,edition:e.sourceEventId},{stage:'Estimate',id:e.id,edition:pinned.source.estimateVersionId},{stage:'Proposal',id:s.proposalId,edition:pinned.source.proposalVersionId},{stage:'Delivery',id:s.deliveryId,edition:pinned.deliveryVersionId},{stage:'Accepted contract',id:s.id,edition:v.id},{stage:'Job conversion',id:conversion.id,edition:conversion.snapshot_sha256});}
 const invoices=[];for(const r of (await c.query("SELECT r.id FROM roof_ops.billing_record r JOIN roof_ops.billing_version v ON v.record_id=r.id AND v.number=r.effective_revision WHERE r.kind='invoice' AND v.snapshot->'packet'->'job'->>'id'=$1 ORDER BY r.id",[jobId])).rows){
 const split=await scopedInvoicePayerSplit(c,now,r.id);invoices.push({invoice:split.invoice,totals:split.totals,allocations:split.allocations});}
 return {jobId,stages,invoices,rehearsal,financialEffect:'none',bankClearanceVerified:false};
 },'repeatable-read');
}