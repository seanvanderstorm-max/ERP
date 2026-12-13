import type {Pool,PoolClient} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {billingMember} from '../billing/service.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact,estimateText} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {access,current,decoded} from './schedule.js';
import {certificateState,conflict,integrity,invalid,lock,requestKey} from './certification.js';

type V=Record<string,any>;
function linkEvent(r:V){
 const e=r.event;
 if(!e||e.invoiceId!==r.invoice_id||e.invoiceVersionId!==r.billing_version_id||e.contractId!==r.contract_id||e.progressRevision!==r.progress_revision||
  e.certificateRevision!==r.certificate_revision||e.certificateSha256!==r.certificate_sha256||e.actor!==r.actor||e.action!==r.action||e.revision!==r.revision||
  proposalHash({previousSha256:r.previous_sha256,event:e})!==r.event_sha256)return integrity();
 return {...e,sha256:r.event_sha256} as V;
}
function billingSource(row:V,id:string,jobId:string,basis:string){
 const s=row.snapshot;
 if(s.kind!==row.kind||s.state!=='accepted'||s.id!==row.id||s.packet.contract.id!==id||s.packet.job.id!==jobId||
   row.action!=='accept'||row.effective_revision!==s.revision||s.reviewedBy===s.preparedBy||row.snapshot_sha256!==proposalHash(s))return integrity();
 return {id:row.id as string,versionId:row.version_id as string,sha256:row.snapshot_sha256 as string,kind:row.kind as string,
  reference:s.data.reference as string,invoiceId:(s.data.invoiceId??null) as string|null,
  date:s.data.documentDate as string,amountCents:String(s.packet.calculation[basis==='net_sales'?'baseCents':'totalCents']),
  correctionPending:row.state!=='accepted'};
}
async function report(c:PoolClient,now:RequestContext,id:string,n:number){
 const {basis,active}=await current(c,now,id),{effective,application}=await certificateState(c,id,n);
 if(!effective)return conflict('An accepted certificate is required to reconcile billing');
 const schedule=(await c.query('SELECT * FROM roof_ops.commercial_schedule_event WHERE contract_id=$1 AND revision=$2 AND action=\'accept\'',[id,application.scheduleRevision])).rows[0];
 if(!schedule)return integrity();
 const amountBasis=decoded(schedule,basis).contractAmountBasis;
 if(!['net_sales','total_with_tax'].includes(amountBasis))return integrity();
 const rows=(await c.query(`SELECT r.id,r.kind,r.state,r.effective_revision,v.id AS version_id,v.snapshot_sha256,v.action,v.snapshot
  FROM roof_ops.billing_record r JOIN roof_ops.billing_version v ON v.record_id=r.id AND v.number=r.effective_revision
  WHERE r.kind IN('invoice','credit') AND v.snapshot->'packet'->'contract'->>'id'=$1 ORDER BY r.id`,[id])).rows;
 const sources=rows.map(row=>billingSource(row,id,basis.jobId,amountBasis));
 const links=(await c.query('SELECT DISTINCT ON(invoice_id) * FROM roof_ops.commercial_certificate_billing WHERE contract_id=$1 ORDER BY invoice_id,revision DESC',[id])).rows.map(linkEvent);
 const byInvoice=new Map(links.map(e=>[e.invoiceId,e]));
 const credits=new Map<string,(typeof sources)>();
 for(const s of sources.filter(s=>s.kind==='credit')){const key=s.invoiceId!;credits.set(key,[...(credits.get(key)??[]),s]);}
 const invoices=sources.filter(s=>s.kind==='invoice').map(source=>{
  const prior=byInvoice.get(source.id),linked=prior?.action==='link'&&prior.progressRevision===n;
  const adjustments=credits.get(source.id)??[];
  return {...source,linkSha256:prior?.sha256??null,linked:!!linked,otherApplication:prior?.action==='link'&&prior.progressRevision!==n,
   versionChanged:!!linked&&source.versionId!==prior.invoiceVersionId,pinnedReference:linked?prior.reference:null,pinnedAmountCents:linked?prior.amountCents:null,needsReview:!!linked&&(source.versionId!==prior.invoiceVersionId||source.correctionPending||adjustments.some(a=>a.correctionPending)),
   credits:adjustments,netCents:String(BigInt(source.amountCents)+adjustments.reduce((sum,a)=>sum+BigInt(a.amountCents),0n))};
 });
 const billed=invoices.filter(i=>i.linked).reduce((sum,i)=>sum+BigInt(i.netCents),0n);
 const balance=BigInt(effective.certifiedCents)-billed;
 return {applicationNumber:application.applicationNumber,progressRevision:n,certificateRevision:effective.revision,certificateSha256:effective.sha256,
  certifiedCents:effective.certifiedCents as string,amountBasis,invoices,netBilledCents:String(billed),outstandingCents:String(balance>0n?balance:0n),
  excessCents:String(balance<0n?-balance:0n),reviewRequired:invoices.some(i=>i.needsReview),canLink:active&&now.grants.includes('billing:review')&&now.grants.includes('commercial-schedules:review')};
}
async function authorized(c:PoolClient,ctx:RequestContext,write=false){
 const now=await access(c,ctx,write?'commercial-schedules:review':'commercial-schedules:read');
 return billingMember(c,now,write?'billing:review':'billing:read');
}
export function certificateBilling(pool:Pool,ctx:RequestContext,id:string,n:number){
 return withScope(pool,ctx,async c=>report(c,await authorized(c,ctx),id,n),'repeatable-read');
}
export function changeBillingLink(pool:Pool,ctx:RequestContext,id:string,n:number,body:V,key:string){
 requestKey(key);exact(body,['action','certificateSha256','invoiceId','invoiceVersionId','expectedLinkSha256','notes']);
 if(!['link','unlink'].includes(body.action)||typeof body.invoiceId!=='string'||!uuidPattern.test(body.invoiceId)||typeof body.invoiceVersionId!=='string'||!uuidPattern.test(body.invoiceVersionId))return invalid('Select the exact accepted invoice and link action');
 const notes=estimateText(body.notes,1000,true),requestHash=proposalHash({id,n,body});
 return withScope(pool,ctx,async c=>{
  const now=await authorized(c,ctx,true);await lock(c,now);await current(c,now,id);
  const replay=(await c.query('SELECT * FROM roof_ops.commercial_certificate_billing WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
  if(replay){if(replay.request_sha256!==requestHash)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'Key already used for different billing evidence');return {event:linkEvent(replay),replayed:true};}
  const state=await report(c,now,id,n),invoice=state.invoices.find(i=>i.id===body.invoiceId);
  if(!state.canLink||state.certificateSha256!==body.certificateSha256||!invoice||invoice.versionId!==body.invoiceVersionId||invoice.linkSha256!==body.expectedLinkSha256)return conflict('Refresh the certificate and invoice before linking billing evidence');
  if(invoice.otherApplication||body.action==='unlink'&&!invoice.linked||body.action==='link'&&(invoice.correctionPending||invoice.linked&&!invoice.needsReview))return conflict('This invoice cannot be linked in its current state');
  const prior=(await c.query('SELECT * FROM roof_ops.commercial_certificate_billing WHERE invoice_id=$1 ORDER BY revision DESC LIMIT 1',[invoice.id])).rows[0];
  if((prior?.event_sha256??null)!==invoice.linkSha256)return conflict('This invoice already has a different certification link');
  if(body.action==='link'&&prior?.action==='link'&&prior.billing_version_id===invoice.versionId)return conflict('Invoice version already linked');
  const revision=(prior?.revision??0)+1;
  const event={contractId:id,progressRevision:n,certificateRevision:state.certificateRevision,certificateSha256:state.certificateSha256,invoiceId:invoice.id,
   invoiceVersionId:invoice.versionId,invoiceSha256:invoice.sha256,reference:invoice.reference,amountCents:invoice.amountCents,
   actor:now.subject,action:body.action,notes,revision,createdAt:new Date().toISOString()};
  const sha256=proposalHash({previousSha256:invoice.linkSha256,event});
  await c.query(`INSERT INTO roof_ops.commercial_certificate_billing(tenant_id,entity_id,contract_id,progress_revision,certificate_revision,certificate_sha256,
   invoice_id,billing_version_id,revision,previous_revision,previous_sha256,event_sha256,actor,action,request_key,request_sha256,event)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
   [ctx.tenantId,ctx.entityId,id,n,state.certificateRevision,state.certificateSha256,invoice.id,invoice.versionId,revision,prior?.revision??null,invoice.linkSha256,sha256,now.subject,body.action,key,requestHash,event]);
  return {event:{...event,sha256},replayed:false};
 });
}
