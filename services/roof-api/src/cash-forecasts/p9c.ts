import {supersedeMilestones} from './milestones.js';
import {billingRetained} from '../billing/packet.js';
import {mapRow} from '../records/repository.js';
import {proposalHash} from '../proposals/presentation.js';
import {cashRetained} from '../cash/packet.js';
import {bands,choice,newLine,primary} from './lines.js';
import {bad,date,field,type Rule,type V} from './model.js';
import {chooseSource,sourceField,option,retainSource,type Sources} from './sources.js';
export const invoiceGrants=['jobs:read','billing:read','contracts:read','customers:read','cash:read','ar-shadow:read'];
export const invoices:Sources={kind:'invoice',grants:invoiceGrants,
 async ids(env,job,after,limit){return (await env.c.query(`SELECT id FROM roof_ops.billing_record WHERE kind='invoice' AND state='accepted' AND packet#>>'{job,id}'=$1 AND ($2::uuid IS NULL OR id>$2) ORDER BY id LIMIT $3`,[job,after,limit])).rows.map(r=>r.id);},
 async get(env,jobId,key){const raw=(await env.c.query(`SELECT * FROM roof_ops.billing_record WHERE id=$1 AND kind='invoice' AND state='accepted' AND packet#>>'{job,id}'=$2`,[key,jobId])).rows[0];
   if(!raw)return null;const source=(await billingRetained(env.c,mapRow(raw))).effective;if(!source||source.snapshot.revision!==raw.revision||source.snapshot.packet.currency!=='USD')return null;
   const s=source.snapshot,amount=BigInt(s.packet.calculation.totalCents);
   const related=(await env.c.query(`SELECT DISTINCT r.* FROM roof_ops.cash_record r JOIN roof_ops.cash_version v ON (v.tenant_id,v.entity_id,v.record_id,v.number)=(r.tenant_id,r.entity_id,r.id,r.effective_revision)
     WHERE r.kind='application' AND r.state<>'voided' AND v.snapshot->'data'->'allocations' @> $1::jsonb ORDER BY r.id`,[JSON.stringify([{invoiceId:key}])])).rows;
   let used=0n;const claims:V[]=[];for(const raw of related){const a=(await cashRetained(env.c,mapRow(raw))).effective!;
     for(const l of a.snapshot.data.allocations)if(l.invoiceId===key){used+=BigInt(l.amountCents);claims.push({id:a.id,versionId:a.versionId,sha256:a.sha256,amountCents:l.amountCents});}}
   if(amount<=used)return null;return option('invoice',{id:key,jobId,versionId:source.versionId,sha256:source.sha256,label:s.data.reference,documentDate:s.data.documentDate,dueDate:s.data.dueDate,
    grossCents:String(amount),reservedCents:String(used),amountCents:String(amount-used),applications:claims,authorityId:s.data.authorityId,milestones:s.data.lines});}};
export const actions:Rule[]=[{phase:'P9C',action:'plan_invoice_receipt',title:'Plan an open customer invoice',readGrants:invoiceGrants,sources:invoices,retained:retainSource('invoice'),
 fields:[sourceField('invoice','Open customer invoice','invoice'),field('date','Expected receipt date','date'),field('confidence','Confidence','select',bands)],async execute(env,d){
   const invoice=await chooseSource(env,invoices,d.invoice);primary(env.plan!,'invoice',invoice.id);const data={invoice:d.invoice,date:date(d.date),confidence:choice(d.confidence,bands)};
   if(data.date<invoice.documentDate)return bad('The receipt date must be on or after the invoice date.');
   const superseded=await supersedeMilestones(env,invoice);
   return {data,result:{...superseded,changes:[...superseded.changes,newLine({label:invoice.label,date:data.date,direction:'inflow',amountCents:invoice.amountCents,category:'receivable',confidence:data.confidence,sourceKind:'invoice',source:{...invoice.pin,grossCents:invoice.grossCents,reservedCents:invoice.reservedCents,authorityId:invoice.authorityId,milestones:invoice.milestones}})],
      sourceEvidence:invoice}};}}];
