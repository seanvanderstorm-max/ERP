import {mapRow} from '../records/repository.js';
import {payableRetained} from '../payables/packet.js';
import {payableCapacity} from '../payables/subcontract-retainage.js';
import {disbursementRetained} from '../disbursements/packet.js';
import {acceptedReleaseClaims,releasedForBill} from '../disbursements/retainage-release.js';
import {option,type Sources} from './sources.js';
import {corrupt,type Env,type V} from './model.js';
export const billGrants=['jobs:read','payables:read','shadow:read','disbursements:read'];
export function linkedCommitment(s:V){const doc=s.packet.source.effective.snapshot,issueId=doc.data.issueId;if(!issueId)return {issueId:null,matchedCents:'0'};
  const costs=new Map(doc.data.lines.map((l:V)=>[l.key,l.purchaseLineKey]));
  const matched=s.packet.calculation.lines.filter((l:V)=>costs.get(l.sourceLineKey)).reduce((n:bigint,l:V)=>n+BigInt(l.amountCents),0n);
  return {issueId,matchedCents:String(matched)};}
export const bills:Sources={kind:'bill',grants:billGrants,async ids(env,job,after,limit){return (await env.c.query(`SELECT id FROM roof_ops.payable_record WHERE kind='bill' AND state='accepted' AND packet#>>'{source,effective,snapshot,jobId}'=$1 AND ($2::uuid IS NULL OR id>$2) ORDER BY id LIMIT $3`,[job,after,limit])).rows.map(r=>r.id);},
 async get(env,jobId,key){const raw=(await env.c.query(`SELECT * FROM roof_ops.payable_record WHERE id=$1 AND kind='bill' AND state='accepted' AND packet#>>'{source,effective,snapshot,jobId}'=$2`,[key,jobId])).rows[0];if(!raw)return null;
   const v=(await payableRetained(env.c,mapRow(raw))).effective;if(!v||v.snapshot.revision!==raw.revision||v.snapshot.packet.calculation.currency!=='USD')return null;
   const s=v.snapshot,related=(await env.c.query(`SELECT r.* FROM roof_ops.disbursement_record r JOIN roof_ops.disbursement_version v ON (v.tenant_id,v.entity_id,v.record_id,v.number)=(r.tenant_id,r.entity_id,r.id,r.effective_revision)
      WHERE r.state<>'voided' AND ((r.kind='application' AND v.snapshot#>'{data,allocations}' @> $1::jsonb) OR (r.kind='retainage_release' AND v.snapshot#>>'{data,billId}'=$2)) ORDER BY r.id`,[JSON.stringify([{billId:key}]),key])).rows;
   const records=[];for(const r of related)records.push(await disbursementRetained(env.c,mapRow(r)));
   const claims=acceptedReleaseClaims(records,new Set([key])),release=releasedForBill(claims,key),capacity=payableCapacity(s.packet.calculation);
   let reserved=0n;const applications:V[]=[];for(const r of records)if(r.root.kind==='application'){const e=r.effective!;for(const l of e.snapshot.data.allocations)if(l.billId===key){reserved+=BigInt(l.amountCents);applications.push({id:e.id,versionId:e.versionId,sha256:e.sha256,amountCents:l.amountCents});}}
   if(reserved>=capacity+release)return null;return option('bill',{id:key,versionId:v.versionId,sha256:v.sha256,jobId,label:s.packet.calculation.reference,
    documentDate:s.data.documentDate,dueDate:s.data.dueDate,amountCents:String(capacity+release-reserved),grossCents:s.packet.calculation.totalCents,payableCents:String(capacity),releasedCents:String(release),
    reservedCents:String(reserved),...linkedCommitment(s),applications,claims});}};
