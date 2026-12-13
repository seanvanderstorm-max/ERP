import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {bad,id,sha,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {payeeKey} from './mortgage-endorsements.js';
import {applicationFacts,externalApplication,externalCandidate,externalHistory,externalTable} from './collection-external-applications.js';
import {nativeApplication,nativeApplicationCounterparts} from './collection-native-applications.js';
import {fileConflict,fileCorrupt} from './depreciation-errors.js';

export const reservationTable='roof_ops.collection_application_reservation';
export function applicationPin(p:V):V{
  if(p?.kind==='external'){
    exact(p,['kind','sourceId','reviewSha256']);if(!sha(p.reviewSha256))return bad('Select the verified external source checksum.');
    return {kind:p.kind,sourceId:id(p.sourceId),reviewSha256:p.reviewSha256};
  }
  const keys=['applicationId','applicationVersionId','invoiceId','invoiceVersionId','receiptId','receiptVersionId'];
  exact(p,['kind',...keys]);if(p.kind!=='roofus')return bad('Choose an existing native or verified external accounting application.');
  return {kind:p.kind,...Object.fromEntries(keys.map(k=>[k,id(p[k])]))};
}
export async function readCollectionApplication(c:PoolClient,job:V,source:V,fresh:boolean):Promise<V>{
  return source.kind==='external'?externalApplication(c,job,source,fresh):nativeApplication(c,job,source,fresh);
}
const key=(s:string)=>proposalHash(payeeKey(s));
function identities(a:V){return {trace:key(a.receiptTrace),receipt:key(a.receiptReference),invoice:key(a.invoiceReference),line:key(a.applicationReference)};}
function mirrorConflict(a:V,b:V){
  const sameFunds=payeeKey(a.receiptTrace)===payeeKey(b.receiptTrace)||payeeKey(a.receiptReference)===payeeKey(b.receiptReference);
  const sameInvoice=payeeKey(a.invoiceReference)===payeeKey(b.invoiceReference);
  const sameLine=sameInvoice&&payeeKey(a.applicationReference)===payeeKey(b.applicationReference);
  if(sameFunds&&(a.receiptCents!==b.receiptCents||a.receiptDate!==b.receiptDate||a.payerRole!==b.payerRole||payeeKey(a.payerName)!==payeeKey(b.payerName)))return true;
  if(sameInvoice&&(a.invoiceCents!==b.invoiceCents||a.invoiceDate!==b.invoiceDate))return true;
  if(sameLine)return !sameFunds||a.appliedCents!==b.appliedCents||a.applicationDate!==b.applicationDate;
  return sameFunds&&sameInvoice;
}
/** Resolve counterpart records once per page. Only an actual conflicting identity affects a candidate. */
export async function applicationCounterparts(c:PoolClient,job:V,kind:string,candidates:V[]):Promise<V[]>{
  if(!candidates.length)return [];
  if(kind==='external')return nativeApplicationCounterparts(c,job,candidates);
  const related=(a:V)=>candidates.some(b=>payeeKey(a.receiptTrace)===payeeKey(b.receiptTrace)||payeeKey(a.receiptReference)===payeeKey(b.receiptReference)||payeeKey(a.invoiceReference)===payeeKey(b.invoiceReference));
  const out:V[]=[];
  const {rows}=await c.query('SELECT r.source_id,r.event->\'data\' AS source_data FROM '+externalTable+
      " r WHERE r.job_id=$1 AND r.action='record' AND EXISTS(SELECT 1 FROM "+externalTable+" v WHERE v.source_id=r.source_id AND v.action='verify') AND NOT EXISTS(SELECT 1 FROM "+
      externalTable+" x WHERE x.source_id=r.source_id AND x.action='void')",[job.id]);
  for(const row of rows)if(related(row.source_data)){
    const {item}=await externalHistory(c,row.source_id);if(!item||item.jobId!==job.id||item.status!=='verified')return fileCorrupt();out.push(externalCandidate(item));
  }
  return out;
}
function parentFor(action:string){
  switch(action){
    case 'match_decision_receipt':case 'void_decision_match':return 'depreciation_event_id';
    case 'match_promise_receipt':case 'void_promise_match':return 'promise_event_id';
    default:return fileCorrupt();
  }
}
const isAllocation=(action:string)=>action==='match_decision_receipt'||action==='match_promise_receipt';
function validateAllocation(r:V,e:V){
  const d=e.data,promise=e.action==='match_promise_receipt',target=promise?d.promiseId:d.decisionId;
  const a=d.application,p=d.source,k=identities(a);
  if(!target||r.id!==d.matchId||r.target_id!==target||promise&&(e.promiseId!==target||r.customer_id!==e.customerId)||
    r.amount_cents!==d.amountCents||r.source_kind!==p.kind||r.receipt_trace_key!==k.trace||
    r.receipt_reference_key!==k.receipt||r.invoice_key!==k.invoice||r.application_key!==k.line)return fileCorrupt();
  if(p.kind==='roofus'&&(r.application_version_id!==p.applicationVersionId||r.receipt_version_id!==p.receiptVersionId||r.invoice_version_id!==p.invoiceVersionId))return fileCorrupt();
  if(p.kind==='external'&&(r.review_source_id!==p.sourceId||r.review_sha!==p.reviewSha256||r.review_action!=='verify'))return fileCorrupt();
}
const reservationSelect='SELECT r.*,coalesce(d.event,pe.event) AS linked_event,coalesce(d.event_sha256,pe.event_sha256) AS linked_sha,v.source_id AS review_source_id,v.event_sha256 AS review_sha,v.action AS review_action FROM '+
  reservationTable+' r LEFT JOIN roof_ops.claim_depreciation_event d ON (r.tenant_id,r.entity_id,r.depreciation_event_id)=(d.tenant_id,d.entity_id,d.id) '+
  'LEFT JOIN roof_ops.collection_promise_event pe ON (r.tenant_id,r.entity_id,r.promise_event_id)=(pe.tenant_id,pe.entity_id,pe.id) LEFT JOIN '+externalTable+
  ' v ON (r.tenant_id,r.entity_id,r.external_review_id)=(v.tenant_id,v.entity_id,v.id)';
function linked(r:V){
  const e=r.linked_event;
  if(!e||proposalHash(e)!==r.linked_sha||r[parentFor(e.action)]!==e.id||r.id!==e.id||r.job_id!==e.jobId)return fileCorrupt();
  return e as V;
}
function validated(r:V){
  const e=linked(r);
  if(r.action!=='allocate'||!isAllocation(e.action))return fileCorrupt();
  validateAllocation(r,e);return e.data as V;
}
function verifyVoid(r:V,original:V){
  const e=linked(r);
  if(isAllocation(e.action)||r.action!=='void'||r.original_id!==e.data.matchId||
     !original||original.id!==r.original_id||original.linked_sha!==e.data.matchSha256||original[parentFor(e.action)]!==original.id)return fileCorrupt();
  validated(original);
  if(e.action==='void_promise_match'&&(r.target_id!==e.promiseId||r.customer_id!==e.customerId))return fileCorrupt();
  for(const field of ['target_id','job_id','customer_id','amount_cents','receipt_trace_key','receipt_reference_key','invoice_key','application_key','source_kind',
    'external_review_id','application_version_id','receipt_version_id','invoice_version_id'])if(r[field]!==original[field])return fileCorrupt();
}
export async function verifyReservation(c:PoolClient,e:V){
  const r=(await c.query(reservationSelect+' WHERE r.id=$1',[e.id])).rows[0];
  if(!r||r.linked_sha!==e.sha256||linked(r).action!==e.action)return fileCorrupt();
  if(isAllocation(e.action)){validated(r);return;}
  const original=(await c.query(reservationSelect+' WHERE r.id=$1',[r.original_id])).rows[0];
  verifyVoid(r,original);
}
export async function applicationCapacity(c:PoolClient,job:V,candidate:V,targetId?:string,counterparts?:V[]){
  const a=applicationFacts(candidate),p=candidate.source,k=identities(a);
  const rows=(await c.query('SELECT base.*,x.id AS void_id FROM ('+
    reservationSelect+" WHERE r.customer_id=$1 AND r.action='allocate') base LEFT JOIN "+reservationTable+
    " x ON (x.tenant_id,x.entity_id,x.original_id)=(base.tenant_id,base.entity_id,base.id) AND x.action='void' "+
    "WHERE base.receipt_trace_key=$2 OR base.receipt_reference_key=$3 OR (base.job_id=$4 AND base.invoice_key=$5 AND base.application_key=$6) "+
    "OR base.linked_event#>>'{data,source,receiptId}'=$7 OR (base.linked_event#>>'{data,source,applicationId}'=$8 AND base.linked_event#>>'{data,source,invoiceId}'=$9)",
    [job.customerId,k.trace,k.receipt,job.id,k.invoice,k.line,p.receiptId??null,p.applicationId??null,p.invoiceId??null])).rows;
  const mirrors=counterparts??await applicationCounterparts(c,job,p.kind,[candidate]);
  let usedReceipt=0n,usedLine=0n,sameTarget=false,ambiguous=mirrors.some(m=>mirrorConflict(candidate,m));
  for(const row of rows){
    const d=validated(row),o=d.application,cents=BigInt(d.amountCents);
    if(row.void_id){
      const reversal=(await c.query(reservationSelect+' WHERE r.id=$1',[row.void_id])).rows[0];
      if(!reversal)return fileCorrupt();verifyVoid(reversal,row);continue;
    }
    const nativePair=p.kind==='roofus'&&d.source.kind==='roofus';
    const sameFunds=row.receipt_trace_key===k.trace||row.receipt_reference_key===k.receipt||nativePair&&p.receiptId===d.source.receiptId;
    const sameInvoice=row.job_id===job.id&&(row.invoice_key===k.invoice||nativePair&&p.invoiceId===d.source.invoiceId);
    const sameLine=sameInvoice&&(row.application_key===k.line||nativePair&&p.applicationId===d.source.applicationId);
    if(sameFunds){
      usedReceipt+=cents;
      if(a.receiptCents!==o.receiptCents||a.receiptDate!==o.receiptDate||a.payerRole!==o.payerRole)ambiguous=true;
    }
    if(sameLine){
      usedLine+=cents;if(row.target_id===targetId)sameTarget=true;
      if(!sameFunds||p.kind!==row.source_kind&&(a.appliedCents!==o.appliedCents||a.applicationDate!==o.applicationDate))ambiguous=true;
    }
    if(sameFunds&&sameInvoice&&p.kind!==row.source_kind&&!sameLine)ambiguous=true;
  }
  const line=BigInt(a.appliedCents)-usedLine,funds=BigInt(a.receiptCents)-usedReceipt,available=line<funds?line:funds;
  return {matchedCents:String(usedLine),availableCents:ambiguous||available<0n?'0':String(available),sameTarget,ambiguous};
}
export async function externalInUse(c:PoolClient,sourceId:string){
  return !!(await c.query('SELECT 1 FROM '+reservationTable+' r JOIN '+externalTable+" s ON s.id=r.external_review_id WHERE s.source_id=$1 AND r.action='allocate' AND NOT EXISTS (SELECT 1 FROM "+
    reservationTable+" x WHERE x.action='void' AND x.original_id=r.id) LIMIT 1",[sourceId])).rowCount;
}
export async function writeReservation(c:PoolClient,ctx:RequestContext,job:V,e:V){
  const parent=parentFor(e.action);
  const cols='tenant_id,entity_id,id,job_id,customer_id,target_id,'+parent+',original_id,action,amount_cents,receipt_trace_key,receipt_reference_key,invoice_key,application_key,source_kind,external_review_id,application_version_id,receipt_version_id,invoice_version_id';
  if(!isAllocation(e.action)){
    const inserted=await c.query('INSERT INTO '+reservationTable+'('+cols+') SELECT tenant_id,entity_id,$1,job_id,customer_id,target_id,$1,id,\'void\',amount_cents,receipt_trace_key,receipt_reference_key,invoice_key,application_key,source_kind,external_review_id,application_version_id,receipt_version_id,invoice_version_id FROM '+
      reservationTable+" WHERE id=$2 AND action='allocate' AND "+parent+"=id AND job_id=$3 AND customer_id=$4 AND ($5::uuid IS NULL OR target_id=$5)",
      [e.id,e.data.matchId,job.id,job.customerId,e.promiseId??null]);if(inserted.rowCount!==1)return fileCorrupt();return;
  }
  const d=e.data,p=d.source,k=identities(d.application);
  const reviewId=p.kind==='external'?(await c.query('SELECT id FROM '+externalTable+" WHERE source_id=$1 AND event_sha256=$2 AND action='verify'",[p.sourceId,p.reviewSha256])).rows[0]?.id:null;
  if(p.kind==='external'&&!reviewId)return fileConflict('The external application verification is unavailable.');
  await c.query('INSERT INTO '+reservationTable+'('+cols+") VALUES($1,$2,$3,$4,$5,$6,$3,NULL,'allocate',$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)",
    [ctx.tenantId,ctx.entityId,e.id,job.id,job.customerId,parent==='promise_event_id'?d.promiseId:d.decisionId,d.amountCents,k.trace,k.receipt,k.invoice,k.line,p.kind,reviewId,p.applicationVersionId??null,p.receiptVersionId??null,p.invoiceVersionId??null]);
}
