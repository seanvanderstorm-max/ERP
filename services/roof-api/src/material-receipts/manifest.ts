import {createHash} from 'node:crypto';
import {stockCountPreservation} from '../stock/count-journal.js';
import {preserveOperations} from '../stock/operations/journal.js';
import {stockVariancePreservation} from '../stock/variances.js';
import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {requireGrant} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {mapRow} from '../records/repository.js';
import {stableJSON} from '../estimates/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {fail,supplierPayload} from '../purchasing/issuance-contract.js';
import {materialReceiptAccess,consumedQuantities} from './service.js';
import {normalizeReceipt,receiptCalculation,receiptAssessment,quantity,type V} from './calculation.js';
export async function scopedMaterialReceiptManifest(c:PoolClient,ctx:RequestContext){
 materialReceiptAccess(ctx);requireGrant(ctx,'material-receipts:export');const records=(await c.query('SELECT * FROM roof_ops.material_receipt WHERE branch_id=ANY($1::uuid[]) ORDER BY id',[ctx.branchIds])).rows,versions=(await c.query('SELECT v.* FROM roof_ops.material_receipt_version v JOIN roof_ops.material_receipt r ON r.tenant_id=v.tenant_id AND r.entity_id=v.entity_id AND r.id=v.record_id WHERE r.branch_id=ANY($1::uuid[]) ORDER BY v.record_id,v.number',[ctx.branchIds])).rows,commands=(await c.query('SELECT d.* FROM roof_ops.material_receipt_command d JOIN roof_ops.material_receipt r ON r.tenant_id=d.tenant_id AND r.entity_id=d.entity_id AND r.id=d.record_id WHERE r.branch_id=ANY($1::uuid[]) ORDER BY d.subject,d.key',[ctx.branchIds])).rows;
 const bad=():never=>fail('MATERIAL_RECEIPT_INTEGRITY',503,'Receipt source, private evidence, review, allocation, version or command integrity failed');
 for(const v of versions){const s=v.snapshot,source=s.sourceSnapshot;if(proposalHash(s)!==v.snapshot_sha256||s.id!==v.record_id||s.revision!==v.number||source.state!=='acknowledged'||source.id!==s.issueId||source.branchId!==s.branchId||source.purchaseSnapshot.jobId!==s.jobId||proposalHash(source)!==s.sourceSha256||proposalHash(source.payload)!==source.payloadSha256||stableJSON(supplierPayload(source.purchaseSnapshot,source.id,source.payload.document.purchaseOrderNumber))!==stableJSON(source.payload))bad();
  const pin=(await c.query('SELECT * FROM roof_ops.purchase_issue_event WHERE id=$1',[s.sourceVersionId])).rows[0];if(!pin||pin.issue_id!==s.issueId||pin.snapshot_sha256!==s.sourceSha256||stableJSON(pin.snapshot)!==stableJSON(source))bad();
  try{if(stableJSON(normalizeReceipt(s.data,source))!==stableJSON(s.data)||stableJSON(receiptCalculation(s.data,source))!==stableJSON(s.calculation))bad();if(s.assessment){const consumed=Object.fromEntries(s.assessment.lines.map((l:V)=>[l.key,l.otherRetained]));if(stableJSON(receiptAssessment(s.data,source,consumed))!==stableJSON(s.assessment)||s.assessment.overRetained)bad();}}catch{bad();}
  if(s.state==='accepted'&&(s.preparedBy===s.reviewedBy||!s.reviewNotes||!s.assessment||!s.evidenceSnapshot||s.effectiveRevision===null))bad();
  if(!!s.evidenceSnapshot!==!!s.data.evidence)bad();if(s.evidenceSnapshot){const e=s.evidenceSnapshot,d=(await c.query('SELECT v.*,d.job_id,content.bytes FROM roof_ops.document_version v JOIN roof_ops.document d ON d.tenant_id=v.tenant_id AND d.entity_id=v.entity_id AND d.id=v.document_id JOIN roof_ops.document_content content ON content.tenant_id=v.tenant_id AND content.entity_id=v.entity_id AND content.id=v.object_id WHERE v.id=$1',[e.versionId])).rows[0];if(!d||d.document_id!==e.documentId||d.job_id!==s.jobId||s.data.evidence?.versionId!==e.versionId||s.data.evidence?.documentId!==e.documentId||d.sha256!==e.sha256||createHash('sha256').update(d.bytes).digest('hex')!==e.sha256||d.byte_length!==e.byteLength||d.number!==e.number||s.state==='accepted'&&e.scanState!=='clean')bad();}
 }
 const issues=new Map<string,V>();for(const r of records){const history=versions.filter(v=>v.record_id===r.id);if(history.length!==r.revision||history.some((v,i)=>v.number!==i+1)||stableJSON(history.at(-1)?.snapshot)!==stableJSON(mapRow(r)))bad();if(r.effective_revision!==null){const effective=history.find(v=>v.number===r.effective_revision);if(!effective||effective.action!=='accept'||effective.snapshot.state!=='accepted'||effective.snapshot.effectiveRevision!==effective.number||r.state==='voided')bad();if(r.state==='accepted'&&['data','calculation','evidenceSnapshot','assessment','preparedBy','reviewedBy','reviewNotes'].some(k=>stableJSON(effective.snapshot[k])!==stableJSON(mapRow(r)[k])))bad();}issues.set(r.issue_id,r.source_snapshot);}
 for(const [id,s] of issues){const consumed=await consumedQuantities(c,id);for(const l of s.payload.document.lines)if(quantity(consumed[l.key]??'0')>quantity(l.quantity))bad();}
 const seen=new Set();for(const command of commands){const version=versions.find(v=>v.id===command.response?.versionId);if(!version||seen.has(version.id)||version.record_id!==command.record_id||version.actor!==command.subject||stableJSON(command.response.record)!==stableJSON(version.snapshot))bad();seen.add(version.id);}if(seen.size!==versions.length)bad();
 const counts=await stockCountPreservation(c,ctx);
 const variances=await stockVariancePreservation(c,counts);
 const operations=await preserveOperations(c,ctx);
 const evidence={records,versions,commands,...(operations.length?{inventoryOperations:operations}:{}),...(counts.length?{stockCounts:counts}:{}),...(variances.length?{stockVariances:variances}:{})};
 return {...evidence,sha256:proposalHash(evidence)};
}
export const materialReceiptManifest=(pool:Pool,ctx:RequestContext)=>withScope(pool,ctx,c=>scopedMaterialReceiptManifest(c,ctx),true);
