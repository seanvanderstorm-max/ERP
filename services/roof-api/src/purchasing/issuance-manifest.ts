import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {requireGrant} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {mapRow} from '../records/repository.js';
import {purchasingAccess} from './service.js';
import {stableJSON} from '../estimates/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {supplierPayload,fail,type V} from './issuance-contract.js';
import {changeIssue} from './issuance.js';
export async function scopedIssuanceManifest(c:PoolClient,ctx:RequestContext){
 purchasingAccess(ctx);requireGrant(ctx,'purchasing:export');const args=[ctx.branchIds];
 const authorities=(await c.query('SELECT * FROM roof_ops.purchase_authority WHERE branch_id=ANY($1::uuid[]) ORDER BY id',args)).rows,
 issues=(await c.query('SELECT * FROM roof_ops.purchase_issue WHERE branch_id=ANY($1::uuid[]) ORDER BY id',args)).rows,
 events=(await c.query('SELECT e.* FROM roof_ops.purchase_issue_event e JOIN roof_ops.purchase_issue i ON i.tenant_id=e.tenant_id AND i.entity_id=e.entity_id AND i.id=e.issue_id WHERE i.branch_id=ANY($1::uuid[]) ORDER BY e.issue_id,e.number',args)).rows,
 receipts=(await c.query('SELECT r.* FROM roof_ops.purchase_issue_receipt r JOIN roof_ops.purchase_issue i ON i.tenant_id=r.tenant_id AND i.entity_id=r.entity_id AND i.id=r.issue_id WHERE i.branch_id=ANY($1::uuid[]) ORDER BY r.subject,r.key',args)).rows,
 effects=(await c.query('SELECT e.* FROM roof_ops.synthetic_purchase_effect e JOIN roof_ops.purchase_issue i ON i.tenant_id=e.tenant_id AND i.entity_id=e.entity_id AND i.id=e.issue_id WHERE i.branch_id=ANY($1::uuid[]) ORDER BY e.identity',args)).rows;
 const bad=()=>fail('ISSUANCE_INTEGRITY',503,'Supplier authorization, frozen payload, history or receipt integrity failed');
 for(const raw of issues){const t:V=mapRow(raw),p=t.purchaseSnapshot,version=(await c.query('SELECT * FROM roof_ops.purchase_version WHERE id=$1',[t.purchaseVersionId])).rows[0],history=events.filter(e=>e.issue_id===t.id);
  if(!version||version.record_id!==t.purchaseId||version.number!==t.purchaseRevision||version.snapshot_sha256!==t.purchaseSha256||proposalHash(p)!==t.purchaseSha256||stableJSON(version.snapshot)!==stableJSON(p)||p.state!=='prepared'||p.branchId!==t.branchId||[p.preparedBy,p.reviewedBy].includes(t.authorizedBy)||proposalHash(t.payload)!==t.payloadSha256||t.identity!==t.payload.identity||stableJSON(supplierPayload(p,t.id,t.payload.document.purchaseOrderNumber))!==stableJSON(t.payload)||t.authoritySnapshot.id!==t.authorityId||t.authoritySnapshot.memberId!==t.authorizedBy||t.authoritySnapshot.branchId!==t.branchId||!t.authoritySnapshot.synthetic||BigInt(t.authoritySnapshot.limitCents)<BigInt(t.payload.document.totalCents)||t.adapter.mode!=='synthetic')bad();
  if(history.length!==t.revision||history.some((e,i)=>e.number!==i+1)||stableJSON(history.at(-1)?.snapshot)!==stableJSON(t))bad();
  for(const e of history){if(proposalHash(e.snapshot)!==e.snapshot_sha256||e.snapshot.id!==t.id||e.snapshot.revision!==e.number||e.snapshot.purchaseSha256!==t.purchaseSha256||e.snapshot.payloadSha256!==t.payloadSha256||stableJSON(e.snapshot.payload)!==stableJSON(t.payload)||stableJSON(e.snapshot.purchaseSnapshot)!==stableJSON(p)||stableJSON(e.snapshot.authoritySnapshot)!==stableJSON(t.authoritySnapshot)||stableJSON(e.snapshot.adapter)!==stableJSON(t.adapter))bad();}
  if(t.receipt&&(t.receipt.identity!==t.identity||t.receipt.payloadSha256!==t.payloadSha256||t.receipt.provider!==t.adapter.provider||t.receipt.mode!==t.adapter.mode||!['sent','acknowledged'].includes(t.receipt.status)||['sent','acknowledged'].includes(t.state)&&t.receipt.status!==t.state||!t.receipt.signature))bad();
 }
 const seen=new Set();for(const r of receipts){const e=events.find(e=>e.id===r.event_id);if(!e||seen.has(e.id)||e.issue_id!==r.issue_id||e.actor!==r.subject||stableJSON(r.response.issue)!==stableJSON(e.snapshot)||r.response.eventId!==e.id)bad();seen.add(e.id);}for(const e of events)if(['authorize','enqueue','cancel','reconcile'].includes(e.action)&&!seen.has(e.id))bad();
 for(const effect of effects){const t=issues.find(t=>t.id===effect.issue_id);if(!t||effect.identity!==t.identity||effect.payload_sha256!==t.payload_sha256||effect.receipt.identity!==t.identity||effect.receipt.payloadSha256!==t.payload_sha256)bad();}
 return {authorities,issues,events,receipts,effects,sha256:proposalHash({authorities,issues,events,receipts,effects})};
}
export const issuanceManifest=(pool:Pool,ctx:RequestContext)=>withScope(pool,ctx,c=>scopedIssuanceManifest(c,ctx),true);
export async function recoverIssueLeases(pool:Pool,ctx:RequestContext){purchasingAccess(ctx);requireGrant(ctx,'purchasing:export');return withScope(pool,ctx,async c=>{const rows=(await c.query("SELECT * FROM roof_ops.purchase_issue WHERE branch_id=ANY($1::uuid[]) AND state IN('authorized','queued','processing','uncertain','blocked') ORDER BY id FOR UPDATE",[ctx.branchIds])).rows;for(const t of rows)await changeIssue(c,ctx,t.id,{state:'uncertain',dispatched:true,lease_id:null,lease_until:null,error_code:'RESTORED_BOUNDARY'},'recover','Restored pending authorization fenced, including snapshots before dispatch; reconcile original supplier identity without resending');return rows.length;});}
