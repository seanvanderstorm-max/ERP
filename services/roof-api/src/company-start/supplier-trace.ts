import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import {vendorStatementMember} from '../vendor-statements/service.js';
import {apStatementJournals,paymentStatementJournals,vendorActivity} from '../vendor-statements/packet.js';
import {purchaseOrderNumbers} from '../purchasing/po-numbers.js';
import {calendarDay} from '../supplements/package-submissions.js';
import type {V} from '../claims/amendment-base.js';
export async function supplierJobTrace(pool:Pool,ctx:RequestContext,jobId:string){
 return withScope(pool,ctx,async c=>{const now=await vendorStatementMember(c,ctx,'supplier-statements:read',false);
 const job=(await c.query('SELECT id FROM roof_ops.job WHERE id=$1 AND branch_id=ANY($2::uuid[])',[jobId,now.branchIds])).rows[0];if(!job)throw new ApiError('NOT_FOUND',404,'Job not found.');
 const ap=await apStatementJournals(c),payments=await paymentStatementJournals(c),rows=[];
 const cutoff=calendarDay(new Date().toISOString(),'America/Chicago');
 const related=ap.rows.filter(j=>j.sourceSnapshot?.packet?.source?.effective?.snapshot?.jobId===jobId),vendors=new Set<string>(related.map(j=>j.sourceSnapshot.packet.vendor.id));
 for(const vendorId of vendors){const activity=vendorActivity(vendorId,cutoff,ap,payments);
 for(const bill of activity.bills){const journal=related.find(j=>j.id===bill.journalId);if(!journal)continue;
 const source=journal.sourceSnapshot.packet.source.effective,issueId=source.snapshot.data.issueId,receipts=[];
 const issue=issueId?(await c.query('SELECT i.purchase_id,i.purchase_version_id,i.purchase_sha256 FROM roof_ops.purchase_issue i JOIN roof_ops.purchase_record p ON p.id=i.purchase_id WHERE i.id=$1 AND p.job_id=$2',[issueId,jobId])).rows[0]:null;
 if(issueId&&!issue)throw new ApiError('TRACE_INTEGRITY',503,'The purchase issue could not be traced to this job.');
 for(const ref of source.snapshot.data.operationalRefs.filter((v:V)=>v.kind==='receipt')){const receipt=(await c.query('SELECT * FROM roof_ops.material_receipt_version WHERE id=$1 AND record_id=$2',[ref.versionId,ref.id])).rows[0];
 if(!receipt||receipt.snapshot.jobId!==jobId||receipt.snapshot_sha256!==proposalHash(receipt.snapshot))throw new ApiError('TRACE_INTEGRITY',503,'The material receipt edition could not be verified.');receipts.push({id:ref.id,versionId:ref.versionId});}
 const number=issue?(await purchaseOrderNumbers(c,[issue.purchase_id])).get(issue.purchase_id):null;
 rows.push({vendorId,bill,poNumber:number,purchaseVersionId:issue?.purchase_version_id??null,receipts,sourceVersionId:source.versionId});}}
 return {jobId,cutoff,rows,financialEffect:'none',scope:'shadow_journals',bankClearanceVerified:false};
 },true);
}