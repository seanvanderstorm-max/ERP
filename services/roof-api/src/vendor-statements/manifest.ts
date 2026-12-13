import type {Pool,PoolClient} from 'pg';
import {createHash} from 'node:crypto';
import type {RequestContext} from '../auth/context.js';
import {requireGrant} from '../auth/context.js';
import type {V} from '../material-receipts/calculation.js';
import {withScope} from '../db/scope.js';
import {mapRow} from '../records/repository.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {fail} from '../purchasing/issuance-contract.js';
import {scopedDisbursementShadowManifest} from '../disbursement-shadow/manifest.js';
import {scopedShadowManifest} from '../shadow/manifest.js';
import {scopedPayableManifest} from '../payables/manifest.js';
import {vendorStatementMember} from './service.js';
import {supplierDeclarationVersion,vendorStatementOpening,noOpening} from './opening.js';
import {normalizeVendorStatement,vendorStatementRetained,apStatementJournals,paymentStatementJournals,vendorActivity,engine} from './packet.js';

export async function scopedVendorStatementManifest(c:PoolClient,ctx:RequestContext){
 const records=(await c.query('SELECT * FROM roof_ops.vendor_statement_record ORDER BY id')).rows;
 const versions=(await c.query('SELECT * FROM roof_ops.vendor_statement_version ORDER BY record_id,number')).rows;
 const commands=(await c.query('SELECT * FROM roof_ops.vendor_statement_command ORDER BY subject,key')).rows;
 if(records.length){ctx=await vendorStatementMember(c,ctx,'supplier-statements:export',false);await scopedDisbursementShadowManifest(c,ctx);await scopedShadowManifest(c,ctx);await scopedPayableManifest(c,ctx);}
 const bad=(what:string):never=>fail('VENDOR_STATEMENT_INTEGRITY',503,'Supplier statement recovery mismatch: '+what);
 const ap=await apStatementJournals(c),payments=await paymentStatementJournals(c);
 const apById=new Map(ap.rows.map(j=>[j.id,j])),paymentById=new Map(payments.rows.map(j=>[j.id,j]));
 const proofRefs=(ds:V[])=>ds.map(d=>[d.jobId,d.documentId,d.versionId]);
 for(const v of versions){
  const s=v.snapshot,p=s.packet;
  if(proposalHash(s)!==v.snapshot_sha256||s.id!==v.record_id||s.revision!==v.number||s.tenantId!==ctx.tenantId||s.entityId!==ctx.entityId||stableJSON(normalizeVendorStatement(s.kind,s.data))!==stableJSON(s.data)||p.kind!==s.kind||p.entityId!==ctx.entityId||p.engine!==engine||p.bookAuthority!=='quickbooks'||p.purpose!=='synthetic_supplier_statement'||p.currency!=='USD'||p.externalRelease!==false||p.productionBalance!==false||p.externallyReconciled!==false||p.delivered!==false||p.vendor.id!==s.data.vendorId||p.cutoff!==s.data.cutoff)bad('version');
  const {basisSha256,...basis}=p;
  if(proposalHash(basis)!==basisSha256||stableJSON(proofRefs(s.data.documents))!==stableJSON(proofRefs(p.documents)))bad('basis');
  for(const d of p.documents){
   const a=(await c.query('SELECT v.*,d.job_id,j.branch_id,b.bytes FROM roof_ops.document_version v JOIN roof_ops.document d ON d.tenant_id=v.tenant_id AND d.entity_id=v.entity_id AND d.id=v.document_id JOIN roof_ops.job j ON j.tenant_id=d.tenant_id AND j.entity_id=d.entity_id AND j.id=d.job_id JOIN roof_ops.document_content b ON b.tenant_id=v.tenant_id AND b.entity_id=v.entity_id AND b.id=v.object_id WHERE v.id=$1',[d.versionId])).rows[0];
   if(!a||a.document_id!==d.documentId||a.job_id!==d.jobId||!ctx.branchIds.includes(a.branch_id)||a.sha256!==d.sha256||a.byte_length!==d.byteLength||createHash('sha256').update(a.bytes).digest('hex')!==d.sha256||new Date(a.created_at)>new Date(v.created_at))bad('documents');
  }
  // A statement retains its supplier identity even when that supplier is later renamed or retired.
  const vendor=p.vendor,purchase=(await c.query('SELECT * FROM roof_ops.purchase_version WHERE id=$1',[vendor.versionId])).rows[0],snapshot=purchase?.snapshot;
  if(!purchase||purchase.record_id!==vendor.id||purchase.snapshot_sha256!==vendor.sha256||proposalHash(snapshot)!==vendor.sha256||stableJSON(snapshot)!==stableJSON(vendor.snapshot)||new Date(purchase.created_at)>new Date(v.created_at)||snapshot.kind!=='vendor'||snapshot.state!=='active'||snapshot.id!==vendor.id||snapshot.revision!==vendor.revision||snapshot.branchId!==vendor.branchId||snapshot.data.name!==vendor.name||snapshot.tenantId!==ctx.tenantId||snapshot.entityId!==ctx.entityId||!ctx.branchIds.includes(vendor.branchId))bad('vendor');
  const pinnedAp:V[]=[],pinnedPayments:V[]=[],seenJournals=new Set<string>();
  for(const j of p.journals){
   if(!['ap','payment'].includes(j.ledger)||seenJournals.has(j.ledger+':'+j.id))bad('journals');
   seenJournals.add(j.ledger+':'+j.id);
   const live=j.ledger==='ap'?apById.get(j.id):paymentById.get(j.id);
   if(!live||live.sha256!==j.sha256||new Date(live.created_at)>new Date(v.created_at))bad('journals');
   (j.ledger==='ap'?pinnedAp:pinnedPayments).push(live);
  }
  const recomputed=vendorActivity(p.vendor.id,p.cutoff,{rows:pinnedAp},{rows:pinnedPayments});
  for(const k of ['activity','excluded','bills','credits','balances','control'])if(stableJSON((recomputed as V)[k])!==stableJSON(p[k]))bad('recompute:'+k);
  // Reproduce the declared opening from its immutable supplier declaration, never today's declaration.
  let expected:V=noOpening();const o=p.opening;
  if(!o)bad('opening');
  if(o.declarationVersionId){
   const dv=(await c.query('SELECT id,record_id,created_at FROM roof_ops.opening_version WHERE id=$1',[o.declarationVersionId])).rows[0];
   if(!dv||new Date(dv.created_at)>new Date(v.created_at))bad('opening-version');
   const decl=await supplierDeclarationVersion(c,o.declarationVersionId,'x','id');
   if(decl.sha256!==o.declarationSha256)bad('opening-hash');
   expected=vendorStatementOpening(decl,p.vendor.id,p.cutoff,recomputed.balances,{rows:pinnedAp},{rows:pinnedPayments});
  }
  if(stableJSON(expected)!==stableJSON(o)||p.openingBalanceKnown!==(o.applied===true))bad('opening');
  if(o.applied===true)requireGrant(ctx,'openings:read');
  if(s.state==='accepted'&&(s.reviewedBy===s.preparedBy||!s.reviewedBy||!s.reviewNotes||!s.effectiveRevision||p.documents.some((d:V)=>d.scanState!=='clean'||d.number!==d.documentRevision)))bad('acceptance');
 }
 for(const raw of records){
  const r=mapRow(raw) as V,h=versions.filter(v=>v.record_id===r.id);
  if(h.length!==r.revision||h.some((v,i)=>v.number!==i+1)||stableJSON(h.at(-1)?.snapshot)!==stableJSON(r))bad('history');
  await vendorStatementRetained(c,r);
  for(const v of h){
   const s=v.snapshot;
   if(s.kind!==r.kind||s.data.vendorId!==h[0].snapshot.data.vendorId)bad('identity');
   if(v.action==='accept'&&(s.reviewedBy!==v.actor||s.state!=='accepted'||s.effectiveRevision!==v.number))bad('accept-version');
   if(s.state==='accepted'){
    const a=h.find(a=>a.number===s.effectiveRevision);
    if(!a||a.action!=='accept'||['packet','data','preparedBy','reviewedBy','reviewNotes'].some(k=>stableJSON(a.snapshot[k])!==stableJSON(s[k])))bad('effective');
   }
  }
 }
 const seen=new Set();
 for(const cmd of commands){
  const v=versions.find(v=>v.id===cmd.response?.versionId);
  if(!v||seen.has(v.id)||v.actor!==cmd.subject||v.record_id!==cmd.record_id||stableJSON(v.snapshot)!==stableJSON(cmd.response.record))bad('command');
  seen.add(v.id);
 }
 if(seen.size!==versions.length)bad('command-count');
 return {records,versions,commands,sha256:proposalHash({records,versions,commands})};
}
export const vendorStatementManifest=(pool:Pool,ctx:RequestContext)=>withScope(pool,ctx,c=>scopedVendorStatementManifest(c,ctx),true);
