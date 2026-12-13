import {billingRetained} from '../billing/packet.js';
import {mapRow} from '../records/repository.js';
import {option,type Sources} from './sources.js';
import {replaceLine} from './lines.js';
import {corrupt,type Env,type V} from './model.js';
export const milestoneGrants=['billing:read','contracts:read','customers:read','jobs:read','documents:read'];
export async function milestonePosition(env:Env,jobId:string,id:string){
 const raw=(await env.c.query("SELECT * FROM roof_ops.billing_record WHERE kind='authority' AND id=$1 AND packet#>>'{job,id}'=$2",[id,jobId])).rows[0];
 if(!raw?.effective_revision)return null;const a=(await billingRetained(env.c,mapRow(raw))).effective!;
 const billed=new Map<string,bigint>(),claims:V[]=[];
 const related=(await env.c.query(`SELECT r.* FROM roof_ops.billing_record r JOIN roof_ops.billing_version v ON (v.tenant_id,v.entity_id,v.record_id,v.number)=(r.tenant_id,r.entity_id,r.id,r.effective_revision)
 WHERE r.kind='invoice' AND r.state<>'voided' AND v.snapshot#>>'{data,authorityId}'=$1 ORDER BY r.id`,[id])).rows;
 for(const r of related){const e=(await billingRetained(env.c,mapRow(r))).effective!;
   for(const l of e.snapshot.data.lines)billed.set(l.milestoneKey,(billed.get(l.milestoneKey)??0n)+BigInt(l.baseCents)+BigInt(l.taxCents));
   claims.push({id:e.id,versionId:e.versionId,sha256:e.sha256});}
 const milestones=a.snapshot.data.milestones.map((m:V)=>{const approved=BigInt(m.approvedBaseCents)+BigInt(m.approvedTaxCents),used=billed.get(m.key)??0n;
   return {key:m.key,label:m.label,approvedCents:String(approved),billedCents:String(used),availableCents:String(approved>used?approved-used:0n)};});
 return {id,jobId,versionId:a.versionId,sha256:a.sha256,label:a.snapshot.data.title,contractId:a.snapshot.data.contractId,state:raw.state,milestones,claims};
}
export const authorities:Sources={kind:'milestone',grants:milestoneGrants,
 async ids(env,job,after,limit){return (await env.c.query(`SELECT id FROM roof_ops.billing_record WHERE kind='authority' AND state='accepted' AND packet#>>'{job,id}'=$1 AND ($2::uuid IS NULL OR id>$2) ORDER BY id LIMIT $3`,[job,after,limit])).rows.map(r=>r.id);},
 async get(env,job,id){const p=await milestonePosition(env,job,id);return p?.state==='accepted'&&p.milestones.some((m:V)=>m.availableCents!=='0')?option('milestone',p):null;}};
export async function supersedeMilestones(env:Env,invoice:V){
 const old=env.plan!.lines.filter((l:V)=>l.sourceKind==='milestone'&&l.source.id===invoice.authorityId);
 const changes:V[]=[],removeIds:string[]=[],supersessions:V[]=[];if(!old.length)return {changes,removeIds,supersessions};
 const position=await milestonePosition(env,invoice.jobId,invoice.authorityId);if(!position)return corrupt();
 for(const l of old){const available=BigInt(position.milestones.find((m:V)=>m.key===l.source.milestoneKey)?.availableCents??'0');
   if(BigInt(l.amountCents)<=available)continue;
   supersessions.push({lineId:l.id,originalCents:l.amountCents,remainingCents:String(available),invoiceId:invoice.id});
   if(available)changes.push(replaceLine(l,{amountCents:String(available)}));else removeIds.push(l.id);}
 return {changes,removeIds,supersessions};
}
