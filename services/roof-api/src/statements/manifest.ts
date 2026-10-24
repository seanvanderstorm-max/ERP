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
import {statementMember} from './service.js';
import {normalizeStatement,statementRetained,arJournals,customerActivity,engine} from './packet.js';
export async function scopedStatementManifest(c:PoolClient,ctx:RequestContext){const records=(await c.query('SELECT * FROM roof_ops.statement_record ORDER BY id')).rows,versions=(await c.query('SELECT * FROM roof_ops.statement_version ORDER BY record_id,number')).rows,commands=(await c.query('SELECT * FROM roof_ops.statement_command ORDER BY subject,key')).rows;if(records.length){ctx=await statementMember(c,ctx,'statements:export',false);await scopedCashShadowManifest(c,ctx);}const bad=(what:string):never=>fail('STATEMENT_INTEGRITY',503,'Statement recovery mismatch: '+what);
 const ar=await arJournals(c),cash=await cashShadowJournals(c),arById=new Map(ar.rows.map(j=>[j.id,j])),cashById=new Map(cash.rows.map(j=>[j.id,j])),proofRefs=(ds:V[])=>ds.map(d=>[d.jobId,d.documentId,d.versionId]);
 for(const v of versions){const s=v.snapshot,p=s.packet;if(proposalHash(s)!==v.snapshot_sha256||s.id!==v.record_id||s.revision!==v.number||stableJSON(normalizeStatement(s.kind,s.data))!==stableJSON(s.data)||p.kind!==s.kind||p.entityId!==ctx.entityId||p.engine!==engine||p.bookAuthority!=='quickbooks'||p.purpose!=='synthetic_customer_statement'||p.currency!=='USD'||p.externalRelease!==false||p.productionBalance!==false||p.openingBalanceKnown!==false||p.externallyReconciled!==false||p.delivered!==false||p.customer.id!==s.data.customerId||p.cutoff!==s.data.cutoff)bad('version');const {basisSha256,...basis}=p;if(proposalHash(basis)!==basisSha256||stableJSON(proofRefs(s.data.documents))!==stableJSON(proofRefs(p.documents)))bad('basis');
  for(const d of p.documents){const a=(await c.query('SELECT v.*,d.job_id,j.branch_id,b.bytes FROM roof_ops.document_version v JOIN roof_ops.document d ON d.tenant_id=v.tenant_id AND d.entity_id=v.entity_id AND d.id=v.document_id JOIN roof_ops.job j ON j.tenant_id=d.tenant_id AND j.entity_id=d.entity_id AND j.id=d.job_id JOIN roof_ops.document_content b ON b.tenant_id=v.tenant_id AND b.entity_id=v.entity_id AND b.id=v.object_id WHERE v.id=$1',[d.versionId])).rows[0];if(!a||a.document_id!==d.documentId||a.job_id!==d.jobId||!ctx.branchIds.includes(a.branch_id)||a.sha256!==d.sha256||a.byte_length!==d.byteLength||createHash('sha256').update(a.bytes).digest('hex')!==d.sha256)bad('documents');}
  const customer=(await c.query('SELECT id,created_at FROM roof_ops.customer WHERE id=$1',[p.customer.id])).rows[0];if(!customer||new Date(customer.created_at)>new Date(v.created_at))bad('customer');
  const pinnedAr:V[]=[],pinnedCash:V[]=[];for(const j of p.journals){const live=j.ledger==='ar'?arById.get(j.id):cashById.get(j.id);if(!live||live.sha256!==j.sha256||new Date(live.created_at)>new Date(v.created_at))bad('journals');(j.ledger==='ar'?pinnedAr:pinnedCash).push(live);}
  const recomputed=customerActivity(p.customer.id,p.cutoff,{rows:pinnedAr},{rows:pinnedCash});
  for(const k of ['activity','excluded','invoices','credits','balances','control'])if(stableJSON((recomputed as V)[k])!==stableJSON(p[k]))bad('recompute:'+k);
  if(s.state==='accepted'&&(s.reviewedBy===s.preparedBy||!s.reviewedBy||!s.reviewNotes||!s.effectiveRevision||p.documents.some((d:V)=>d.scanState!=='clean'||d.number!==d.documentRevision)))bad('acceptance');}
 const seen=new Set();for(const raw of records){const r=mapRow(raw) as V,h=versions.filter(v=>v.record_id===r.id);if(h.length!==r.revision||h.some((v,i)=>v.number!==i+1)||stableJSON(h.at(-1)?.snapshot)!==stableJSON(r))bad('history');await statementRetained(c,r);for(const v of h){const s=v.snapshot;if(s.kind!==r.kind||s.data.customerId!==h[0].snapshot.data.customerId)bad('identity');if(v.action==='accept'&&(s.reviewedBy!==v.actor||s.state!=='accepted'||s.effectiveRevision!==v.number))bad('accept-version');if(s.state==='accepted'){const a=h.find(a=>a.number===s.effectiveRevision);if(!a||a.action!=='accept'||stableJSON(a.snapshot.packet)!==stableJSON(s.packet)||stableJSON(a.snapshot.data)!==stableJSON(s.data))bad('effective');}}}
 for(const cmd of commands){const v=versions.find(v=>v.id===cmd.response?.versionId);if(!v||seen.has(v.id)||v.actor!==cmd.subject||v.record_id!==cmd.record_id||stableJSON(v.snapshot)!==stableJSON(cmd.response.record))bad('command');seen.add(v.id);}if(seen.size!==versions.length)bad('command-count');
 return {records,versions,commands,sha256:proposalHash({records,versions,commands})};}
export const statementManifest=(pool:Pool,ctx:RequestContext)=>withScope(pool,ctx,c=>scopedStatementManifest(c,ctx),true);
