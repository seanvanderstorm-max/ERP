import type {PoolClient} from 'pg';
import {bad,headPin,id,sha,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {disputeTable,journalRows,journalStamp,noRecord,requestDigest} from './collection-job-journal.js';
import {invoiceHistory,portionCents,retainedInvoice} from './collection-invoice-payers.js';
import {fileConflict,fileCorrupt} from './depreciation-errors.js';
import {checklistZone} from './mortgage-checklist.js';
import {collectionEvidence} from './mortgage-endorsement-evidence.js';
import {sourceDay} from './mortgage-endorsements.js';
import {sourceParagraph} from './mortgage-draws.js';
import {followupFacts,followupInput,projectFollowup} from './dispute-followups.js';
import {disputeResolutionView,isResolution,projectResolution,resolutionFacts,resolutionInput} from './dispute-resolutions.js';

export function disputeInput(p:V,opening:boolean):V{
  if(!opening){
    if(isResolution(p?.action))return resolutionInput(p);
    if(p?.action==='assign_followup')return followupInput(p);
    exact(p,['action','expectedRevision','expectedSha256','reason','sourceReference']);if(p.action!=='void')return bad('Choose a valid dispute correction.');
    return {action:p.action,...headPin(p),reason:sourceParagraph(p.reason,1000,'the correction reason'),sourceReference:wording(p.sourceReference,200,'the correction source')};
  }
  exact(p,['action','invoiceSourceId','invoiceSha256','payerIndex','amountCents','disputedDate','reason','evidence']);
  if(p.action!=='open'||!sha(p.invoiceSha256)||!Number.isInteger(p.payerIndex)||p.payerIndex<0||p.payerIndex>=50)return bad('Choose the verified invoice and one of its named payer portions.');
  return {action:p.action,invoiceSourceId:id(p.invoiceSourceId),invoiceSha256:p.invoiceSha256,payerIndex:p.payerIndex,amountCents:portionCents(p.amountCents),
    disputedDate:sourceDay(p.disputedDate),reason:sourceParagraph(p.reason,1000,'the reason for the dispute'),evidence:collectionEvidence(p.evidence)};
}
export function openingFacts(cmd:V,source:V,eventId:string,at:string,fresh:boolean):V{
  if(!source.review||source.review.action!=='verify'||source.review.event.sha256!==cmd.invoiceSha256||source.sourceId!==cmd.invoiceSourceId||fresh&&source.status!=='verified')
    return fileConflict('Select a verified source and its exact review.');
  const portion=source.record.portions[cmd.payerIndex];
  if(!portion||BigInt(cmd.amountCents)>BigInt(portion.outstandingCents))return fileConflict('The dispute exceeds this payer’s observed outstanding amount.');
  if(cmd.disputedDate<source.record.invoiceDate||cmd.disputedDate>calendarDay(at,checklistZone))return bad('Use the actual dispute date from the invoice date through today.');
  return {disputeId:eventId,invoice:retainedInvoice(source),payer:{payerIndex:cmd.payerIndex,...portion},amountCents:cmd.amountCents,disputedDate:cmd.disputedDate,reason:cmd.reason,evidence:cmd.evidence};
}
export function disputeTransition(e:V,prior:V|null):V{
  const head={revision:e.revision,sha256:e.sha256},stamp=journalStamp(e);
  if(!prior){
    if(e.action!=='open'||e.id!==e.disputeId||e.id!==e.data.disputeId)return fileCorrupt();
    return {...e.data,...head,jobId:e.jobId,branchId:e.branchId,customerId:e.customerId,status:'open',opened:stamp,voided:null,financialEffect:'none'};
  }
  if(e.action==='assign_followup')return projectFollowup(prior,e);
  if(isResolution(e.action))return projectResolution(prior,e);
  if(e.action!=='void'||prior.status!=='open'||prior.revision!==1)return fileConflict('Choose a newly opened dispute without dependent activity to correct.');
  return {...prior,...head,status:'voided',voided:{...e.data,...stamp}};
}
export async function disputeHistory(c:PoolClient,job:V,recordId:string,knownInvoice?:V){
  const rows=await journalRows(c,disputeTable,job,recordId);if(!rows.length)return noRecord();
  let dispute:V|null=null;const events:V[]=[],receipts:V[]=[];
  const source=knownInvoice??(await invoiceHistory(c,job,rows[0]!.event.data.invoice.sourceId)).item;
  for(const r of rows){
    const e={...r.event,sha256:r.event_sha256},d=e.data,opening=e.action==='open';
    try{
      const fields={...d};if(e.action==='assign_followup')delete fields.prior;
      if(e.action==='record_resolution')delete fields.resolutionId;if(e.action==='reopen_resolution')delete fields.reopenId;
      const cmd=opening?disputeInput({action:e.action,invoiceSourceId:d.invoice.sourceId,invoiceSha256:d.invoice.review.sha256,payerIndex:d.payer.payerIndex,
        amountCents:d.amountCents,disputedDate:d.disputedDate,reason:d.reason,evidence:d.evidence},true):disputeInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...fields},false);
      const facts=opening?openingFacts(cmd,source,e.id,e.createdAt,false):isResolution(e.action)?resolutionFacts(cmd,dispute!,e.id,e.createdAt):
        e.action==='assign_followup'?followupFacts(cmd,dispute!):{reason:cmd.reason,sourceReference:cmd.sourceReference};
      if(requestDigest(job,opening?null:recordId,cmd)!==r.request_sha256||r.invoice_review_id!==source.review.event.id||r.invoice_review_sha256!==source.review.event.sha256||
        proposalHash(facts)!==proposalHash(d))return fileCorrupt();
      dispute=disputeTransition(e,dispute);
    }catch{return fileCorrupt();}
    events.push(e);receipts.push({event:e,requestKey:r.request_key,requestSha256:r.request_sha256});
  }
  return {dispute:dispute!,events,receipts};
}
export async function invoiceBalances(c:PoolClient,job:V,source:V){
  const used=new Map<number,bigint>();
  if(source.review?.action==='verify'){
    const {rows}=await c.query('SELECT record_id FROM '+disputeTable+' WHERE job_id=$1 AND invoice_review_id=$2 AND revision=1 ORDER BY record_id',[job.id,source.review.event.id]);
    for(const r of rows){
      const {dispute}=await disputeHistory(c,job,r.record_id,source);
      if(dispute.status==='open'){const i=dispute.payer.payerIndex;used.set(i,(used.get(i)??0n)+BigInt(disputeResolutionView(dispute).remainingCents));}
    }
  }
  return (source.record.portions as V[]).map((p,payerIndex)=>{
    const sum=used.get(payerIndex)??0n,remaining=BigInt(p.outstandingCents)-sum;if(remaining<0n)return fileCorrupt();
    return {payerIndex,...p,disputedCents:String(sum),availableCents:source.status==='verified'?String(remaining):'0'};
  });
}
