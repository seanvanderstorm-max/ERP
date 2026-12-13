import type {PoolClient} from 'pg';
import {bad,headPin,verifyPrivateEvidence,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {checklistZone} from './mortgage-checklist.js';
import {payeeKey,sourceDay} from './mortgage-endorsements.js';
import {collectionEvidence} from './mortgage-endorsement-evidence.js';
import {fileConflict,fileCorrupt} from './depreciation-errors.js';

export const externalTable='roof_ops.collection_application_observation_event';
const refs=['sourceSystem','accountReference','invoiceReference','receiptReference','receiptTrace','payerName','applicationReference'] as const;
const dates=['invoiceDate','receiptDate','applicationDate'] as const;
const amounts=['invoiceCents','receiptCents','appliedCents'] as const;
export const applicationFields=[...refs,...dates,...amounts,'payerRole'] as const;
export function applicationFacts(p:V):V{
  const data:V={};for(const k of applicationFields)data[k]=p[k];
  return {...data,sourceStatus:p.sourceStatus,bankClearanceVerified:false};
}
export function externalInput(p:V,record:boolean):V{
  if(!record){
    exact(p,['action','expectedRevision','expectedSha256','reason']);
    if(!['verify','return','void'].includes(p.action))return bad('Choose an independent verification, return or sourced correction.');
    return {action:p.action,...headPin(p),reason:wording(p.reason,500,'the review or correction reason')};
  }
  exact(p,['action',...applicationFields,'evidence']);if(p.action!=='record')return bad('Record a source observation from existing books.');
  if(!['carrier','homeowner','other'].includes(p.payerRole))return bad('Select the actual receipt payer role.');
  const data:V={};for(const k of refs)data[k]=wording(p[k],200,'the source '+k);
  for(const k of dates)data[k]=sourceDay(p[k]);
  for(const k of amounts){
    if(typeof p[k]!=='string'||!/^[1-9]\d{0,14}$/.test(p[k]))return bad('Enter actual positive invoice, receipt and application amounts in whole cents.');
    data[k]=p[k];
  }
  if(BigInt(data.appliedCents)>BigInt(data.receiptCents)||BigInt(data.appliedCents)>BigInt(data.invoiceCents))return bad('The applied amount cannot exceed its source receipt or invoice.');
  if(data.applicationDate<data.invoiceDate||data.applicationDate<data.receiptDate)return bad('The application date must be on or after the source invoice and receipt dates.');
  return {action:'record',...data,payerRole:p.payerRole,evidence:collectionEvidence(p.evidence)};
}
function transition(e:V,item:V|null):V{
  const stamp={event:{id:e.id,revision:e.revision,sha256:e.sha256},actor:e.actor,createdAt:e.createdAt},head={revision:e.revision,sha256:e.sha256};
  if(e.action==='record'){
    if(item||e.sourceId!==e.id||e.data.applicationDate>calendarDay(e.createdAt,checklistZone))return fileConflict('Record actual external accounting entries through today.');
    return {sourceId:e.id,jobId:e.jobId,branchId:e.branchId,customerId:e.customerId,...head,status:'awaiting_review',record:{...e.data,...stamp},review:null,voided:null};
  }
  if(!item||item.jobId!==e.jobId||item.branchId!==e.branchId||item.customerId!==e.customerId)return fileCorrupt();
  const change={action:e.action,reason:e.data.reason,...stamp};
  if(e.action==='void'){
    if(item.status!=='verified')return fileConflict('Select a verified observation to void.');
    return {...item,...head,status:'voided',voided:change};
  }
  if(item.status!=='awaiting_review'||item.record.actor===e.actor)return fileConflict('A different staff member must review this outstanding accounting observation.');
  return {...item,...head,status:e.action==='verify'?'verified':'returned',review:change};
}
export async function externalHistory(c:PoolClient,sourceId:string){
  const {rows}=await c.query('SELECT * FROM '+externalTable+' WHERE source_id=$1 ORDER BY revision',[sourceId]);let item:V|null=null;const events:V[]=[],receipts:V[]=[];
  for(const r of rows){
    const e=r.event,previous=events.at(-1);
    if(!e||e.id!==r.id||e.sourceId!==r.source_id||e.jobId!==r.job_id||e.branchId!==r.branch_id||e.customerId!==r.customer_id||e.actor!==r.actor||e.action!==r.action||
      e.revision!==r.revision||e.revision!==(previous?.revision??0)+1||e.previousSha256!==(previous?.sha256??null)||e.previousSha256!==r.previous_sha256||
      e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256||(e.data.evidence?.versionId??null)!==r.document_version_id)return fileCorrupt();
    const command=e.action==='record'?{action:'record',...e.data}:{action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...e.data};
    try{if(proposalHash({jobId:e.jobId,sourceId:e.action==='record'?null:e.sourceId,...externalInput(command,e.action==='record')})!==r.request_sha256)return fileCorrupt();}
    catch{return fileCorrupt();}
    if(e.data.evidence?.kind==='job_document')await verifyPrivateEvidence(c,e.jobId,e.data.evidence,false);
    const entry={...e,sha256:r.event_sha256};try{item=transition(entry,item);}catch{return fileCorrupt();}
    events.push(entry);receipts.push({event:entry,requestKey:r.request_key,requestSha256:r.request_sha256});
  }
  return {item,events,receipts};
}
export const externalTransition=transition;
export const externalSource=(s:V)=>({kind:'external',sourceId:s.sourceId,reviewSha256:s.review.event.sha256});
export function externalCandidate(s:V){
  return {source:externalSource(s),...applicationFacts({...s.record,sourceStatus:'externally_recorded'})};
}
export async function externalApplication(c:PoolClient,job:V,pin:V,fresh:boolean):Promise<V>{
  const {item}=await externalHistory(c,pin.sourceId);
  if(!item||item.jobId!==job.id||item.customerId!==job.customerId||item.branchId!==job.branchId||item.review?.action!=='verify'||
    item.review.event.sha256!==pin.reviewSha256||fresh&&item.status!=='verified')return fileConflict('Select a verified external application from this job at the reviewed edition.');
  return externalCandidate(item);
}
export async function externalPage(c:PoolClient,jobId:string,after:string|null,limit:number,role?:string){
  const sql='SELECT r.source_id FROM '+externalTable+' r WHERE r.job_id=$1 AND r.revision=1 AND ($2::uuid IS NULL OR r.source_id>$2)'+
    (role?' AND r.event#>>\'{data,payerRole}\'=$4 AND EXISTS (SELECT 1 FROM '+externalTable+" v WHERE v.source_id=r.source_id AND v.action='verify') AND NOT EXISTS (SELECT 1 FROM "+externalTable+" x WHERE x.source_id=r.source_id AND x.action='void')":'')+' ORDER BY r.source_id LIMIT $3';
  const {rows}=await c.query(sql,role?[jobId,after,limit,role]:[jobId,after,limit]);const items:V[]=[];
  for(const r of rows){const {item}=await externalHistory(c,r.source_id);if(!item||item.jobId!==jobId)return fileCorrupt();items.push(item);}
  return items;
}
export async function checkExternalVerification(c:PoolClient,item:V){
  const src=item.record,rows=(await c.query('SELECT r.source_id FROM '+externalTable+" r WHERE r.customer_id=$1 AND r.action='verify' AND NOT EXISTS (SELECT 1 FROM "+externalTable+" x WHERE x.source_id=r.source_id AND x.action='void') ORDER BY r.source_id",[item.customerId])).rows;
  let invoiceApplied=0n,receiptApplied=0n;
  for(const r of rows){
    const other=(await externalHistory(c,r.source_id)).item;if(!other||other.status!=='verified')return fileCorrupt();
    const o=other.record,sameBook=payeeKey(src.sourceSystem)===payeeKey(o.sourceSystem)&&payeeKey(src.accountReference)===payeeKey(o.accountReference);
    const sameFunds=payeeKey(src.receiptTrace)===payeeKey(o.receiptTrace)||sameBook&&payeeKey(src.receiptReference)===payeeKey(o.receiptReference);
    const sameInvoice=other.jobId===item.jobId&&payeeKey(src.invoiceReference)===payeeKey(o.invoiceReference);
    if(sameFunds){
      if(src.receiptCents!==o.receiptCents||src.receiptDate!==o.receiptDate||src.payerRole!==o.payerRole||payeeKey(src.payerName)!==payeeKey(o.payerName))
        return fileConflict('The existing receipt reference has different payer, date or amount evidence. Reconcile the source before verification.');
      receiptApplied+=BigInt(o.appliedCents);
    }
    if(sameInvoice){
      if(src.invoiceCents!==o.invoiceCents||src.invoiceDate!==o.invoiceDate)return fileConflict('The invoice reference has a different original amount or date on this job.');
      invoiceApplied+=BigInt(o.appliedCents);
    }
    if(sameInvoice&&payeeKey(src.applicationReference)===payeeKey(o.applicationReference)&&(sameFunds||sameBook))
      return fileConflict('This application to this invoice already has a verified source.');
  }
  if(receiptApplied+BigInt(src.appliedCents)>BigInt(src.receiptCents)||invoiceApplied+BigInt(src.appliedCents)>BigInt(src.invoiceCents))
    return fileConflict('The combined observed applications exceed the actual receipt or invoice amount.');
}
export async function externalPreservation(c:PoolClient,branches:readonly string[]){
  const {rows}=await c.query('SELECT source_id FROM '+externalTable+' WHERE revision=1 AND branch_id=ANY($1::uuid[]) ORDER BY source_id',[branches]);
  const receipts:V[]=[];for(const r of rows)receipts.push(...(await externalHistory(c,r.source_id)).receipts);return receipts;
}
