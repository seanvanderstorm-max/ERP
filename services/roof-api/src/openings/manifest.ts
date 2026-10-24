import type {Pool,PoolClient} from 'pg';
import {createHash} from 'node:crypto';
import type {RequestContext} from '../auth/context.js';
import type {V} from '../material-receipts/calculation.js';
import {withScope} from '../db/scope.js';
import {mapRow} from '../records/repository.js';
import {proposalHash} from '../proposals/presentation.js';
import {stableJSON} from '../estimates/service.js';
import {fail} from '../purchasing/issuance-contract.js';
import {scopedCashShadowManifest} from '../cash-shadow/manifest.js';
import {cashShadowJournals} from '../cash-shadow/packet.js';
import {arJournals} from '../statements/packet.js';
import {openingMember,openingKindAccess} from './service.js';
import {scopedShadowManifest} from '../shadow/manifest.js';
import {supplierFigures,supplierOverlap,apJournals} from './supplier.js';
import {normalizeOpening,openingRetained,openingFigures,openingOverlap,engine,spec} from './packet.js';
/** Recovery manifest: every version's figures, control tie, overlap list and basis hash are re-derived from the declared lines and retained journals, never trusted. */
export async function scopedOpeningManifest(c:PoolClient,ctx:RequestContext){const records=(await c.query('SELECT * FROM roof_ops.opening_record ORDER BY id')).rows,versions=(await c.query('SELECT * FROM roof_ops.opening_version ORDER BY record_id,number')).rows,commands=(await c.query('SELECT * FROM roof_ops.opening_command ORDER BY subject,key')).rows;
 const hasAr=records.some(r=>r.kind==='opening_balance'),hasAp=records.some(r=>r.kind==='supplier_opening');
 if(records.length){ctx=await openingMember(c,ctx,'openings:export',false,'any');if(hasAr){openingKindAccess(ctx,'opening_balance');await scopedCashShadowManifest(c,ctx);}if(hasAp){openingKindAccess(ctx,'supplier_opening');await scopedShadowManifest(c,ctx);}}
 const bad=(what:string):never=>fail('OPENING_INTEGRITY',503,'Opening recovery mismatch: '+what);
 const ar=hasAr?await arJournals(c):{rows:[]},cash=hasAr?await cashShadowJournals(c):{rows:[]},ap=hasAp?await apJournals(c):{rows:[]},proofRefs=(ds:V[])=>ds.map(d=>[d.jobId,d.documentId,d.versionId]);
 for(const v of versions){const s=v.snapshot,p=s.packet;
  if(proposalHash(s)!==v.snapshot_sha256||s.id!==v.record_id||s.revision!==v.number||stableJSON(normalizeOpening(s.kind,s.data))!==stableJSON(s.data)||p.kind!==s.kind||p.entityId!==ctx.entityId||p.engine!==engine||p.bookAuthority!=='quickbooks'||!spec[s.kind]||p.purpose!==spec[s.kind]!.purpose||p.currency!=='USD'||p.externalRelease!==false||p.productionBalance!==false||p.declaredOnly!==true||p.verified!==false||p.postedToLedger!==false||p.externallyReconciled!==false||(s.kind==='supplier_opening'?p.statementsUseOpenings!==false:typeof p.statementsUseOpenings!=='boolean')||p.delivered!==false||p.asOf!==s.data.asOf||p.control.declaredCents!==s.data.controlCents)bad('version');
  const {basisSha256,...basis}=p;if(proposalHash(basis)!==basisSha256||stableJSON(proofRefs(s.data.documents))!==stableJSON(proofRefs(p.documents))||stableJSON(p.lines)!==stableJSON(s.data.lines))bad('basis');
  for(const d of p.documents){const a=(await c.query('SELECT v.*,d.job_id,j.branch_id,b.bytes FROM roof_ops.document_version v JOIN roof_ops.document d ON d.tenant_id=v.tenant_id AND d.entity_id=v.entity_id AND d.id=v.document_id JOIN roof_ops.job j ON j.tenant_id=d.tenant_id AND j.entity_id=d.entity_id AND j.id=d.job_id JOIN roof_ops.document_content b ON b.tenant_id=v.tenant_id AND b.entity_id=v.entity_id AND b.id=v.object_id WHERE v.id=$1',[d.versionId])).rows[0];if(!a||a.document_id!==d.documentId||a.job_id!==d.jobId||!ctx.branchIds.includes(a.branch_id)||a.sha256!==d.sha256||a.byte_length!==d.byteLength||createHash('sha256').update(a.bytes).digest('hex')!==d.sha256)bad('documents');}
  const ap_=s.kind==='supplier_opening',parties:V[]=(ap_?p.vendors:p.customers)??bad('parties'),pk=ap_?'vendorId':'customerId';
  const names=new Map<string,{name:string;revision:number}>();for(const x of parties){const cu=(await c.query(ap_?"SELECT id,created_at FROM roof_ops.purchase_record WHERE id=$1 AND kind='vendor'":'SELECT id,created_at FROM roof_ops.customer WHERE id=$1',[x[pk]])).rows[0];if(!cu||new Date(cu.created_at)>new Date(v.created_at))bad(ap_?'vendor':'customer');names.set(x[pk],{name:x.name,revision:x.revision});}
  const fig:V=ap_?supplierFigures(s.data.lines,s.data.controlCents,names):openingFigures(s.data.lines,s.data.controlCents,names);for(const k of [ap_?'vendors':'customers','totals','control'])if(stableJSON(fig[k])!==stableJSON(p[k]))bad('recompute:'+k);
  // Only versions that re-prepare the packet (create, update, submit, accept) re-derive overlap from the journals that existed then.
  // Reject, revise and void carry the frozen packet forward, so later shadow activity must not invalidate that immutable history.
  if(['create','update','submit','accept'].includes(v.action)){const upTo=(rows:V[])=>({rows:rows.filter(j=>new Date(j.created_at)<=new Date(v.created_at))}),overlap=ap_?supplierOverlap(new Set<string>(parties.map((x:V)=>x.vendorId)),p.asOf,upTo(ap.rows)):openingOverlap(new Set<string>(parties.map((x:V)=>x.customerId)),p.asOf,upTo(ar.rows),upTo(cash.rows));if(stableJSON(overlap)!==stableJSON(p.overlap))bad('recompute:overlap');}
  else{const prev=versions.find(x=>x.record_id===v.record_id&&x.number===v.number-1);if(!prev||stableJSON(prev.snapshot.packet)!==stableJSON(p)||stableJSON(prev.snapshot.data)!==stableJSON(s.data))bad('carry');}
  if(s.state==='accepted'&&(s.reviewedBy===s.preparedBy||!s.reviewedBy||!s.reviewNotes||!s.effectiveRevision||!p.control.matched||p.overlap.length||p.documents.some((d:V)=>d.scanState!=='clean'||d.number!==d.documentRevision)))bad('acceptance');}
 const seen=new Set();for(const raw of records){const r=mapRow(raw) as V,h=versions.filter(v=>v.record_id===r.id);if(h.length!==r.revision||h.some((v,i)=>v.number!==i+1)||stableJSON(h.at(-1)?.snapshot)!==stableJSON(r))bad('history');await openingRetained(c,r);for(const v of h){const s=v.snapshot;if(s.kind!==r.kind)bad('identity');if(v.action==='accept'&&(s.reviewedBy!==v.actor||s.state!=='accepted'||s.effectiveRevision!==v.number))bad('accept-version');if(s.state==='accepted'){const a=h.find(a=>a.number===s.effectiveRevision);if(!a||a.action!=='accept'||stableJSON(a.snapshot.packet)!==stableJSON(s.packet)||stableJSON(a.snapshot.data)!==stableJSON(s.data))bad('effective');}}}
 for(const k of ['opening_balance','supplier_opening'])if(records.filter(r=>r.state==='accepted'&&r.kind===k).length>1)bad('single-accepted');
 for(const cmd of commands){const v=versions.find(v=>v.id===cmd.response?.versionId);if(!v||seen.has(v.id)||v.actor!==cmd.subject||v.record_id!==cmd.record_id||stableJSON(v.snapshot)!==stableJSON(cmd.response.record))bad('command');seen.add(v.id);}if(seen.size!==versions.length)bad('command-count');
 return {records,versions,commands,sha256:proposalHash({records,versions,commands})};}
export const openingManifest=(pool:Pool,ctx:RequestContext)=>withScope(pool,ctx,c=>scopedOpeningManifest(c,ctx),true);
