import type {PoolClient} from 'pg';
import {bad,headPin,id,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {nativeInvoice} from './collection-native-invoices.js';
import {invoiceTable,journalRows,journalStamp,noRecord,requestDigest} from './collection-job-journal.js';
import {fileConflict,fileCorrupt} from './depreciation-errors.js';
import {checklistZone} from './mortgage-checklist.js';
import {collectionEvidence} from './mortgage-endorsement-evidence.js';
import {payeeKey,sourceDay} from './mortgage-endorsements.js';

export function portionCents(v:unknown,allowZero=false):string{
  if(typeof v!=='string'||!/^(0|[1-9]\d{0,14})$/.test(v)||!allowZero&&v==='0')return bad('Enter the source amount in whole cents.');return v;
}
function origin(p:V):V{
  if(p?.kind==='roofus'){
    exact(p,['kind','invoiceId','invoiceVersionId']);return {kind:p.kind,invoiceId:id(p.invoiceId),invoiceVersionId:id(p.invoiceVersionId)};
  }
  exact(p,['kind','sourceSystem','accountReference','invoiceReference','invoiceDate','invoiceCents']);
  if(p.kind!=='external')return bad('Choose an existing accepted invoice or an observed external invoice.');
  return {kind:p.kind,sourceSystem:wording(p.sourceSystem,200,'the accounting system'),accountReference:wording(p.accountReference,200,'the source ledger or account'),
    invoiceReference:wording(p.invoiceReference,200,'the invoice reference'),invoiceDate:sourceDay(p.invoiceDate),invoiceCents:portionCents(p.invoiceCents)};
}
export function invoiceInput(p:V,record:boolean):V{
  if(!record){
    exact(p,['action','expectedRevision','expectedSha256','reason']);if(!['verify','return','void'].includes(p.action))return bad('Choose a review or a correction.');
    return {action:p.action,...headPin(p),reason:wording(p.reason,500,'the review or correction reason')};
  }
  exact(p,['action','source','balanceAsOf','portions','sourceReference','evidence']);
  if(p.action!=='record'||!Array.isArray(p.portions)||!p.portions.length||p.portions.length>50)return bad('Record one to 50 named payer portions.');
  const seen=new Set<string>(),portions=p.portions.map((v:V)=>{
    exact(v,['payerRole','payerName','assignedCents','outstandingCents']);if(!['carrier','homeowner','other'].includes(v.payerRole))return bad('Choose the actual payer role.');
    const payerName=wording(v.payerName,200,'the named payer'),assignedCents=portionCents(v.assignedCents),outstandingCents=portionCents(v.outstandingCents,true),
      key=JSON.stringify([v.payerRole,payeeKey(payerName)]);
    if(seen.has(key)||BigInt(outstandingCents)>BigInt(assignedCents))return bad('Name each payer once and keep its outstanding balance within its assigned amount.');
    seen.add(key);return {payerRole:v.payerRole,payerName,assignedCents,outstandingCents};
  });
  return {action:p.action,source:origin(p.source),balanceAsOf:sourceDay(p.balanceAsOf),portions,sourceReference:wording(p.sourceReference,200,'the payer and balance source'),evidence:collectionEvidence(p.evidence)};
}
export async function invoiceFacts(c:PoolClient,job:V,cmd:V,at:string,fresh:boolean):Promise<V>{
  const source=cmd.source;
  const stated=source.kind==='roofus'?await nativeInvoice(c,job,source,fresh):{...source,sourceStatus:'externally_recorded'};
  if(cmd.balanceAsOf<stated.invoiceDate||cmd.balanceAsOf>calendarDay(at,checklistZone))return bad('The stated balances must be dated from the invoice date through today.');
  if(cmd.portions.reduce((n:bigint,p:V)=>n+BigInt(p.assignedCents),0n)>BigInt(stated.invoiceCents))return bad('Assigned payer portions exceed the invoice face amount.');
  return {source,sourceSystem:stated.sourceSystem,accountReference:stated.accountReference,invoiceReference:stated.invoiceReference,invoiceDate:stated.invoiceDate,
    invoiceCents:stated.invoiceCents,sourceStatus:stated.sourceStatus,balanceAsOf:cmd.balanceAsOf,portions:cmd.portions,sourceReference:cmd.sourceReference,evidence:cmd.evidence};
}
export function invoiceTransition(e:V,prior:V|null):V{
  const stamp=journalStamp(e),head={revision:e.revision,sha256:e.sha256};
  if(!prior){
    if(e.action!=='record'||e.id!==e.sourceId)return fileCorrupt();
    const data=e.data,assigned=(data.portions as V[]).reduce((n,v)=>n+BigInt(v.assignedCents),0n);
    return {sourceId:e.id,jobId:e.jobId,customerId:e.customerId,branchId:e.branchId,...head,status:'awaiting_review',record:{...data,...stamp},
      unassignedCents:String(BigInt(data.invoiceCents)-assigned),review:null,voided:null};
  }
  const change={action:e.action,reason:e.data.reason,...stamp};
  if(e.action==='void'){
    if(prior.status!=='verified')return fileConflict('Choose a verified invoice source to correct.');
    return {...prior,...head,status:'voided',voided:change};
  }
  if(!['verify','return'].includes(e.action)||prior.status!=='awaiting_review'||prior.record.actor===e.actor)return fileConflict('A different staff member must review this outstanding invoice source.');
  return {...prior,...head,status:e.action==='verify'?'verified':'returned',review:change};
}
export async function invoiceHistory(c:PoolClient,job:V,sourceId:string){
  const rows=await journalRows(c,invoiceTable,job,sourceId);if(!rows.length)return noRecord();
  let item:V|null=null;const events:V[]=[],receipts:V[]=[];
  for(const r of rows){
    const e={...r.event,sha256:r.event_sha256},d=e.data;
    try{
      const create=e.action==='record',cmd=create?invoiceInput({action:e.action,source:d.source,portions:d.portions,balanceAsOf:d.balanceAsOf,sourceReference:d.sourceReference,evidence:d.evidence},true):
        invoiceInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,reason:d.reason},false);
      if(requestDigest(job,create?null:sourceId,cmd)!==r.request_sha256||(d.source?.invoiceVersionId??null)!==r.native_version_id||
        proposalHash(create?await invoiceFacts(c,job,cmd,e.createdAt,false):{reason:cmd.reason})!==proposalHash(d))return fileCorrupt();
      item=invoiceTransition(e,item);
    }catch{return fileCorrupt();}
    events.push(e);receipts.push({event:e,requestKey:r.request_key,requestSha256:r.request_sha256});
  }
  return {item:item!,events,receipts};
}
export async function checkInvoiceIdentity(c:PoolClient,job:V,item:V){
  const {rows}=await c.query('SELECT r.record_id,r.event->\'data\' AS data FROM '+invoiceTable+" r WHERE r.job_id=$1 AND r.action='record' "+
    'AND EXISTS(SELECT 1 FROM '+invoiceTable+" v WHERE v.record_id=r.record_id AND v.action='verify') AND NOT EXISTS(SELECT 1 FROM "+invoiceTable+" x WHERE x.record_id=r.record_id AND x.action='void')",[job.id]);
  for(const r of rows){
    if(payeeKey(r.data.invoiceReference)!==payeeKey(item.record.invoiceReference)&&
      !(item.record.source.kind==='roofus'&&r.data.source.invoiceId===item.record.source.invoiceId))continue;
    const existing=(await invoiceHistory(c,job,r.record_id)).item;
    if(existing.status!=='verified')return fileCorrupt();
    return fileConflict('This invoice already has an active verified payer statement on the job; correct that source before replacing it.');
  }
}
export function retainedInvoice(item:V){
  const s=item.record;
  return {sourceId:item.sourceId,review:item.review?.action==='verify'?item.review.event:null,source:s.source,sourceSystem:s.sourceSystem,accountReference:s.accountReference,invoiceReference:s.invoiceReference,
    invoiceDate:s.invoiceDate,invoiceCents:s.invoiceCents,sourceStatus:s.sourceStatus,balanceAsOf:s.balanceAsOf};
}
export async function invoiceSourceCurrent(c:PoolClient,job:V,item:V){
  if(item.record.source.kind==='roofus'&&['awaiting_review','verified'].includes(item.status)){
    try{await nativeInvoice(c,job,item.record.source,true);}catch(error){if(error instanceof ApiError&&error.status===409)return false;throw error;}
  }
  return true;
}
