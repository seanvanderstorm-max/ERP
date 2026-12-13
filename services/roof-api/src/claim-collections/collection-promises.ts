import type {PoolClient} from 'pg';
import {bad,headPin,id,sha,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {journalRows,journalStamp,noRecord,promiseTable,requestDigest} from './collection-job-journal.js';
import {invoiceHistory,invoiceSourceCurrent,portionCents,retainedInvoice} from './collection-invoice-payers.js';
import {disputeHistory} from './collection-payer-disputes.js';
import {disputeResolutionView} from './dispute-resolutions.js';
import {fileConflict,fileCorrupt} from './depreciation-errors.js';
import {checklistZone} from './mortgage-checklist.js';
import {collectionEvidence} from './mortgage-endorsement-evidence.js';
import {sourceDay} from './mortgage-endorsements.js';
import {sourceParagraph} from './mortgage-draws.js';
import {fulfillmentView,isPromiseMatch,matchInput,projectPromiseMatch,promiseMatchFacts,retainedPromiseMatch,withFulfillment} from './promise-fulfillment.js';
import {readCollectionApplication,verifyReservation} from './collection-application-capacity.js';

const termKeys=['promisedBy','promisedCents','promiseDate','expectedDate','sourceKind','sourceReference','evidence'];
export function promisePayerIndex(v:unknown):number{
  if(!Number.isInteger(v)||Number(v)<0||Number(v)>=50)return bad('Choose a stated payer portion.');return Number(v);
}
function normalizedTerms(p:V){
  if(!['conversation','written'].includes(p.sourceKind))return bad('Choose a conversation or written promise source.');
  const promiseDate=sourceDay(p.promiseDate),expectedDate=sourceDay(p.expectedDate);
  if(expectedDate<promiseDate)return bad('The expected payment date cannot precede the promise.');
  return {promisedBy:wording(p.promisedBy,200,'the person who promised payment'),promisedCents:portionCents(p.promisedCents),promiseDate,expectedDate,
    sourceKind:p.sourceKind,sourceReference:wording(p.sourceReference,200,'the source of the promise'),evidence:p.evidence===null?null:collectionEvidence(p.evidence)};
}
export function promiseInput(p:V,create:boolean):V{
  if(!create){
    if(isPromiseMatch(p?.action))return matchInput(p);
    if(p?.action==='revise'){
      exact(p,['action','expectedRevision','expectedSha256','reason',...termKeys]);
      return {action:p.action,...headPin(p),...normalizedTerms(p),reason:sourceParagraph(p.reason,1000,'the reason for changing the promise')};
    }
    exact(p,['action','expectedRevision','expectedSha256','reason','sourceReference']);if(p.action!=='void')return bad('Choose a valid promise correction.');
    return {action:p.action,...headPin(p),reason:sourceParagraph(p.reason,1000,'the reason for voiding the promise'),sourceReference:wording(p.sourceReference,200,'the correction source')};
  }
  exact(p,['action','invoiceSourceId','invoiceSha256','payerIndex','disputeId',...termKeys]);
  if(p.action!=='record'||!sha(p.invoiceSha256))return bad('Choose the verified invoice payer source and its checksum.');
  return {action:p.action,invoiceSourceId:id(p.invoiceSourceId),invoiceSha256:p.invoiceSha256,payerIndex:promisePayerIndex(p.payerIndex),
    disputeId:p.disputeId===null?null:id(p.disputeId),...normalizedTerms(p)};
}
export function revisedPromiseFacts(cmd:V,promise:V,at:string){
  if(promise.status!=='active')return fileConflict('Select an active payment promise to amend.');
  const original=promise.current;
  if(cmd.promiseDate<original.promiseDate||cmd.promiseDate>calendarDay(at,checklistZone))return bad('Use the actual renegotiation date between the current promise date and today.');
  if(cmd.promisedCents===original.promisedCents&&cmd.expectedDate===original.expectedDate)return fileConflict('Change the promised amount or the expected payment date.');
  if(BigInt(cmd.promisedCents)<BigInt(fulfillmentView(promise).matchedCents))return fileConflict('New terms cannot be lower than the cents already matched to this promise.');
  if(BigInt(cmd.promisedCents)>BigInt(promise.payer.outstandingCents)||promise.dispute&&BigInt(cmd.promisedCents)>BigInt(promise.dispute.amountCents))return fileConflict('The new terms exceed the original invoice payer or disputed portion.');
  return {prior:original.event,terms:Object.fromEntries(termKeys.map(k=>[k,cmd[k]])),reason:cmd.reason};
}
function payerFor(source:V,index:number){
  const portion=source.record.portions[index];if(!portion)return fileConflict('Select a payer listed on this invoice.');return {payerIndex:index,...portion} as V;
}
const disputeBasis=(d:V)=>({disputeId:d.disputeId,event:d.opened.event,amountCents:d.amountCents});
export function promiseRecordFacts(cmd:V,source:V,d:V|null,eventId:string,createdAt:string,fresh:boolean){
  if(source.sourceId!==cmd.invoiceSourceId||source.review?.action!=='verify'||source.review.event.sha256!==cmd.invoiceSha256||fresh&&source.status!=='verified')
    return fileConflict('Select an independently verified invoice and named payer.');
  const payer=payerFor(source,cmd.payerIndex),invoice=retainedInvoice(source);
  if(cmd.disputeId!==null&&(!d||d.disputeId!==cmd.disputeId||d.invoice.sourceId!==source.sourceId||d.invoice.review.sha256!==cmd.invoiceSha256||
    d.payer.payerIndex!==cmd.payerIndex||fresh&&d.status!=='open'))return fileConflict('Choose an active dispute involving this invoice and payer.');
  if(cmd.promiseDate<(d?.disputedDate??invoice.invoiceDate)||cmd.promiseDate>calendarDay(createdAt,checklistZone))return bad('Use the actual promise date from its invoice or dispute date through today.');
  if(BigInt(cmd.promisedCents)>BigInt(payer.outstandingCents)||d&&BigInt(cmd.promisedCents)>BigInt(d.amountCents))return fileConflict('A promise cannot exceed the associated payer or dispute balance.');
  const terms=Object.fromEntries(termKeys.map(k=>[k,cmd[k]]));return {promiseId:eventId,invoice,payer,dispute:d?disputeBasis(d):null,terms};
}
function transition(e:V,prior:V|null):V{
  const stamp=journalStamp(e),head={revision:e.revision,sha256:e.sha256};
  if(!prior){
    const {invoice,payer,dispute,terms}=e.data;if(e.action!=='record'||e.id!==e.promiseId||e.id!==e.data.promiseId)return fileCorrupt();
    const original={...terms,...stamp};return {promiseId:e.id,jobId:e.jobId,branchId:e.branchId,customerId:e.customerId,...head,invoice,payer,dispute,original,current:original,status:'active',voided:null,financialEffect:'none'};
  }
  if(isPromiseMatch(e.action))return projectPromiseMatch(prior,e);
  if(e.action==='revise'){
    const current={...e.data.terms,...stamp},change={...current,prior:e.data.prior,reason:e.data.reason};
    const updated={...prior,...head,current,revisions:{items:[...(prior.revisions?.items??[]),change]}};
    return prior.fulfillment?withFulfillment(updated,prior.fulfillment.items):updated;
  }
  if(e.action!=='void'||prior.status!=='active'||fulfillmentView(prior).matchedCents!=='0')return fileConflict('Correct active receipt matches before voiding an active promise.');
  const updated={...prior,...head,status:'voided',voided:{...e.data,...stamp}};return prior.fulfillment?withFulfillment(updated,prior.fulfillment.items):updated;
}
export const promiseTransition=transition;
export async function promiseHistory(c:PoolClient,job:V,recordId:string,knownSource?:V){
  const rows=await journalRows(c,promiseTable,job,recordId);if(!rows.length)return noRecord();
  const opening=rows[0]!.event.data,source=knownSource??(await invoiceHistory(c,job,opening.invoice.sourceId)).item;
  const d=opening.dispute?(await disputeHistory(c,job,opening.dispute.disputeId,source)).dispute:null;
  let promise:V|null=null;const events:V[]=[],receipts:V[]=[];
  for(const r of rows){
    const e={...r.event,sha256:r.event_sha256},data=e.data,first=e.action==='record';
    try{
      const fields=e.action==='revise'?{...data.terms,reason:data.reason}:data;
      const cmd=isPromiseMatch(e.action)?retainedPromiseMatch(e):first?promiseInput({action:e.action,invoiceSourceId:data.invoice.sourceId,invoiceSha256:data.invoice.review.sha256,payerIndex:data.payer.payerIndex,
        disputeId:data.dispute?.disputeId??null,...data.terms},true):promiseInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...fields},false);
      const related=e.action==='match_promise_receipt'?await readCollectionApplication(c,job,data.source,false):undefined;
      const facts=isPromiseMatch(e.action)?promiseMatchFacts(cmd,promise!,e.id,e.createdAt,related):first?promiseRecordFacts(cmd,source,d,e.id,e.createdAt,false):e.action==='revise'?revisedPromiseFacts(cmd,promise!,e.createdAt):{reason:cmd.reason,sourceReference:cmd.sourceReference};
      if(requestDigest(job,first?null:recordId,cmd)!==r.request_sha256||r.invoice_review_id!==source.review.event.id||r.invoice_review_sha256!==source.review.event.sha256||
        r.dispute_open_id!==(d?.opened.event.id??null)||r.dispute_open_sha256!==(d?.opened.event.sha256??null)||proposalHash(facts)!==proposalHash(data))return fileCorrupt();
      promise=transition(e,promise);
      if(isPromiseMatch(e.action))await verifyReservation(c,e);
    }catch{return fileCorrupt();}
    events.push(e);receipts.push({event:e,requestKey:r.request_key,requestSha256:r.request_sha256});
  }
  return {promise:promise!,events,receipts,linkedDispute:d};
}
export async function promiseCapacity(c:PoolClient,job:V,source:V,payerIndex:number,dispute:V|null){
  const invoice=retainedInvoice(source),payer=payerFor(source,payerIndex);
  if(dispute&&(dispute.invoice.sourceId!==source.sourceId||dispute.payer.payerIndex!==payerIndex||dispute.invoice.review.sha256!==source.review?.event.sha256))return fileConflict('Choose a dispute for this exact invoice and payer.');
  let promised=0n,linked=0n;
  if(invoice.review){
    const {rows}=await c.query('SELECT record_id FROM '+promiseTable+" WHERE job_id=$1 AND invoice_review_id=$2 AND revision=1 AND (event#>>'{data,payer,payerIndex}')::integer=$3 ORDER BY record_id",[job.id,invoice.review.id,payerIndex]);
    for(const r of rows){
      const {promise}=await promiseHistory(c,job,r.record_id,source);if(promise.status==='voided')continue;
      const amount=BigInt(promise.current.promisedCents);promised+=amount;if(dispute&&promise.dispute?.disputeId===dispute.disputeId)linked+=amount;
    }
  }
  const remaining=BigInt(payer.outstandingCents)-promised,contested=dispute?disputeResolutionView(dispute).remainingCents:null;
  const subset=contested===null?null:BigInt(contested)>linked?BigInt(contested)-linked:0n;
  if(remaining<0n)return fileCorrupt();
  return {invoice,payer,promisedCents:String(promised),availableCents:String(remaining),
    dispute:dispute?{disputeId:dispute.disputeId,amountCents:dispute.amountCents,promisedCents:String(linked),availableCents:String(subset),
      ...(dispute.resolution?{remainingDisputedCents:contested}:{})}:null};
}
export async function hasPromises(c:PoolClient,job:V,key:'invoice_review_id'|'dispute_open_id',sourceId:string){
  const {rows}=await c.query('SELECT record_id FROM '+promiseTable+' r WHERE job_id=$1 AND '+key+"=$2 AND revision=1 AND NOT EXISTS(SELECT 1 FROM "+promiseTable+" x WHERE x.record_id=r.record_id AND x.action='void') ORDER BY record_id LIMIT 1",[job.id,sourceId]);
  if(!rows.length)return false;const {promise}=await promiseHistory(c,job,rows[0]!.record_id);if(promise.status==='voided')return fileCorrupt();return true;
}
export async function revisionCapacity(c:PoolClient,job:V,promise:V){
  if(promise.status!=='active')return null;
  const {item}=await invoiceHistory(c,job,promise.invoice.sourceId),d=promise.dispute?(await disputeHistory(c,job,promise.dispute.disputeId,item)).dispute:null;
  const capacity=await promiseCapacity(c,job,item,promise.payer.payerIndex,d),own=BigInt(promise.current.promisedCents);
  const payer=BigInt(capacity.availableCents)+own,dispute=capacity.dispute?BigInt(capacity.dispute.availableCents)+own:null;
  const sourceCurrent=item.status==='verified'&&(!d||d.status==='open')&&await invoiceSourceCurrent(c,job,item);
  let max=dispute!==null&&dispute<payer?dispute:payer;if(!sourceCurrent&&own<max)max=own;
  const matched=fulfillmentView(promise).matchedCents;
  return {payerMaximumCents:String(payer),disputeMaximumCents:dispute===null?null:String(dispute),maximumCents:String(max),minimumCents:matched==='0'?'1':matched,sourceCurrent};
}
