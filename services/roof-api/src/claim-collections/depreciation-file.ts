import type {PoolClient} from 'pg';
import {bad,headPin,positive,sha,verifyPrivateEvidence,type V} from '../claims/amendment-base.js';
import {estimateSource} from '../claims/carrier-estimate.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {fileWorkflow} from './depreciation-actions.js';
import {fileConflict,fileCorrupt} from './depreciation-errors.js';
import {readCollectionApplication,verifyReservation} from './collection-application-capacity.js';
import {isReceiptMatch} from './depreciation-receipt-matches.js';
import {mapRow} from '../records/repository.js';

export const depreciationTable='roof_ops.claim_depreciation_event';
export {fileConflict,fileCorrupt};
export function statementPin(s:V){
  return {id:s.id,revision:s.revision,sha256:s.sha256,statementDate:s.statementDate,sourceReference:s.sourceReference,recoverableDepreciationCents:s.recoverableDepreciationCents};
}
export function fileInput(p:V):V{
  const workflow=fileWorkflow(p?.action);if(workflow)return workflow.input(p);
  exact(p,['action','expectedRevision','expectedSha256','statementRevision','statementSha256']);
  if(p.action!=='open'||!positive(p.statementRevision)||!sha(p.statementSha256))return bad('Choose a specific carrier statement edition and checksum.');
  return {action:p.action,...headPin(p),statementRevision:p.statementRevision,statementSha256:p.statementSha256};
}
export function fileFacts(cmd:V,prior:V|null,s:V|null,eventId:string,createdAt:string,actor:string,events:V[],related?:V):V{
  const workflow=fileWorkflow(cmd.action);if(workflow)return workflow.facts(cmd,prior,eventId,createdAt,actor,events,related);
  if(prior)return fileConflict('This claim already has a depreciation collection file.');
  if(!s||s.revision!==cmd.statementRevision||s.sha256!==cmd.statementSha256||s.recoverableDepreciationCents===null)
    return fileConflict('Select a statement edition on this claim with an explicitly stated recoverable maximum.');
  return {statement:statementPin(s),recoverableMaximumCents:s.recoverableDepreciationCents};
}
function opened(e:V):V{
  return {fileId:e.fileId,claimId:e.claimId,jobId:e.jobId,branchId:e.branchId,statement:e.data.statement,recoverableMaximumCents:e.data.recoverableMaximumCents,openedBy:e.actor,openedAt:e.createdAt};
}
export async function depreciationHistory(c:PoolClient,claim:string,cutoff?:string){
  const where=cutoff?" AND ((event->>'createdAt')::timestamptz AT TIME ZONE 'America/Chicago')::date<=$2::date":'';
  const {rows}=await c.query('SELECT * FROM '+depreciationTable+' WHERE claim_id=$1'+where+' ORDER BY revision',cutoff?[claim,cutoff]:[claim]);
  const events:V[]=[],receipts:V[]=[];let file:V|null=null,statement:V|null=null,job:V|null=null;
  for(const r of rows){
    const e=r.event,previous=events.at(-1);
    if(!e||proposalHash(e)!==r.event_sha256||e.id!==r.id||e.fileId!==r.file_id||e.claimId!==r.claim_id||e.jobId!==r.job_id||e.branchId!==r.branch_id||
      e.revision!==r.revision||e.revision!==(previous?.revision??0)+1||e.actor!==r.actor||e.action!==r.action||e.financialEffect!=='none'||
      e.previousSha256!==r.previous_sha256||e.previousSha256!==(previous?.sha256??null)||(e.data?.evidence?.versionId??null)!==r.document_version_id)return fileCorrupt();
    statement=statement??await estimateSource(c,claim,'carrier_statement',r.statement_revision);
    if(!statement||statement.revision!==r.statement_revision||statement.sha256!==r.statement_sha256||statement.jobId!==e.jobId||statement.branchId!==e.branchId)return fileCorrupt();
    const workflow=fileWorkflow(e.action);
    let related:V|undefined;
    if(e.action==='review_recoverability'){
      const revised=await estimateSource(c,claim,'carrier_statement',r.compared_statement_revision);
      if(!revised||revised.revision!==r.compared_statement_revision||revised.sha256!==r.compared_statement_sha256||revised.jobId!==e.jobId||revised.branchId!==e.branchId)return fileCorrupt();
      related=statementPin(revised);
    }else if(r.compared_statement_revision!=null||r.compared_statement_sha256!=null)return fileCorrupt();
    if(e.action==='match_decision_receipt'){
      if(!job){const raw=(await c.query('SELECT * FROM roof_ops.job WHERE id=$1',[e.jobId])).rows[0];if(!raw)return fileCorrupt();job=mapRow(raw);}
      related=await readCollectionApplication(c,job!,e.data.source,false);
    }
    try{
      const cmd=workflow?workflow.retained(e):fileInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,statementRevision:r.statement_revision,statementSha256:r.statement_sha256});
      if(e.fileId!==(file?.fileId??e.id)||proposalHash(fileFacts(cmd,file,statement,e.id,e.createdAt,e.actor,events,related))!==proposalHash(e.data)||proposalHash({claimId:claim,...cmd})!==r.request_sha256)return fileCorrupt();
    }catch{return fileCorrupt();}
    if(e.data.evidence?.kind==='job_document')await verifyPrivateEvidence(c,e.jobId,e.data.evidence,false);
    const entry={...e,sha256:r.event_sha256};events.push(entry);receipts.push({event:entry,requestKey:r.request_key,requestSha256:r.request_sha256});
    if(isReceiptMatch(e.action))await verifyReservation(c,entry);
    file=workflow?workflow.project(file!,entry):opened(entry);
  }
  return {file,statement,events,receipts};
}
export async function depreciationPreservation(c:PoolClient,branches:readonly string[]){
  const {rows}=await c.query('SELECT claim_id FROM '+depreciationTable+' WHERE branch_id=ANY($1::uuid[]) AND revision=1 ORDER BY claim_id',[branches]);
  const receipts:V[]=[];for(const r of rows)receipts.push(...(await depreciationHistory(c,r.claim_id)).receipts);return receipts;
}
