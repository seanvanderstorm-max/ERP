import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,id,verifyPrivateEvidence,type V} from '../claims/amendment-base.js';
import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import {getRecord} from '../records/repository.js';
import {collectionRead,collectionWrite} from './case-access.js';
import {fileConflict,fileCorrupt} from './depreciation-errors.js';

export const invoiceTable='roof_ops.collection_invoice_payer_event',disputeTable='roof_ops.collection_dispute_event',promiseTable='roof_ops.collection_promise_event';
export type JournalTable=typeof invoiceTable|typeof disputeTable|typeof promiseTable;
const keys={[invoiceTable]:'sourceId',[disputeTable]:'disputeId',[promiseTable]:'promiseId'} as const;
const recordKey=(table:JournalTable)=>keys[table];
const evidenceOf=(e:V)=>e.data.evidence??e.data.terms?.evidence;
export const pageLimit=(q:unknown)=>q===undefined?25:typeof q==='string'&&/^[1-9]\d{0,2}$/.test(q)&&Number(q)<=100?Number(q):bad('Choose 1 to 100 records per page.');
export const journalPin=(e:V)=>({id:e.id,revision:e.revision,sha256:e.sha256});
export const journalStamp=(e:V)=>({event:journalPin(e),actor:e.actor,createdAt:e.createdAt});
export const noRecord=():never=>{throw new ApiError('NOT_FOUND',404,'This collection record was not found on this job.');};
export function assertJournalHead(cmd:V,head:V){
  if(cmd.expectedRevision!==head.revision||cmd.expectedSha256!==head.sha256)return fileConflict('This record changed. Open the current edition before saving.');
}
export async function collectionMember(c:PoolClient,ctx:RequestContext,required:string[],write=false){
  for(const g of required)requireGrant(ctx,g);
  const sql=write?'SELECT * FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3':
    'SELECT * FROM roof_ops.identity_member WHERE id=$1 AND tenant_id=$2 AND entity_id=$3 AND disabled_at IS NULL';
  const member=(await c.query(sql,[ctx.subject,ctx.tenantId,ctx.entityId])).rows[0];if(!member)throw new ApiError('FORBIDDEN',403,'Current membership required.');
  return {...ctx,grants:ctx.grants.filter(g=>member.grants.includes(g)),branchIds:ctx.branchIds.filter(b=>member.branch_ids.includes(b))};
}
export async function collectionBranchAccess(c:PoolClient,ctx:RequestContext,branchId:string){
  const required=['jobs:read',collectionRead],now=await collectionMember(c,ctx,required);
  for(const g of required)requireGrant(now,g,branchId);
  if(!(await c.query('SELECT id FROM roof_ops.branch WHERE id=$1 AND disabled_at IS NULL',[branchId])).rowCount)return noRecord();
  return now;
}
export async function collectionJobAccess(c:PoolClient,ctx:RequestContext,jobId:string,write=false){
  const required=['jobs:read','billing:read',collectionRead,write?collectionWrite:collectionRead];
  const now=await collectionMember(c,ctx,required,write);
  if(write)await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);
  const job=await getRecord(c,now,'jobs',id(jobId)) as V;for(const g of required)requireGrant(now,g,job.branchId);
  const branch=write?await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[job.branchId]):await c.query('SELECT id FROM roof_ops.branch WHERE id=$1 AND disabled_at IS NULL',[job.branchId]);
  if(!branch.rowCount)return noRecord();
  return {now,job,writable:job.state!=='archived'&&now.grants.includes(collectionWrite)};
}
export const requestDigest=(job:V,recordId:string|null,cmd:V)=>proposalHash({jobId:job.id,recordId,...cmd});
export async function journalRows(c:PoolClient,t:JournalTable,job:V,recordId:string){
  const {rows}=await c.query('SELECT * FROM '+t+' WHERE job_id=$1 AND record_id=$2 ORDER BY revision',[job.id,recordId]);
  const k=recordKey(t);let prev:V|undefined;
  for(const r of rows){
    const e=r.event;
    if(!e||e[k]!==recordId||e[k]!==r.record_id||e.id!==r.id||e.jobId!==job.id||e.jobId!==r.job_id||e.customerId!==job.customerId||e.customerId!==r.customer_id||
      e.branchId!==job.branchId||e.branchId!==r.branch_id||e.actor!==r.actor||e.action!==r.action||e.revision!==r.revision||e.revision!==(prev?.revision??0)+1||
      e.previousSha256!==r.previous_sha256||e.previousSha256!==(prev?.sha256??null)||e.financialEffect!=='none'||proposalHash(e)!==r.event_sha256||
      (evidenceOf(e)?.versionId??null)!==r.document_version_id)return fileCorrupt();
    if(evidenceOf(e)?.kind==='job_document')await verifyPrivateEvidence(c,job.id,evidenceOf(e),false);
    prev={...e,sha256:r.event_sha256};
  }
  return rows;
}
export async function verifyNewEvidence(c:PoolClient,now:RequestContext,job:V,p:V){if(p.kind==='job_document'){
  requireGrant(now,'documents:read',job.branchId);await verifyPrivateEvidence(c,job.id,p,true);
}}
export function makeEntry(table:JournalTable,now:RequestContext,job:V,prior:V|null,action:string,data:V,eventId=randomUUID()){
  const k=recordKey(table),e={id:eventId,[k]:prior?.[k]??eventId,jobId:job.id,branchId:job.branchId,customerId:job.customerId,action,
    actor:now.subject,revision:(prior?.revision??0)+1,previousSha256:prior?.sha256??null,createdAt:new Date().toISOString(),data,financialEffect:'none'};
  return {...e,sha256:proposalHash(e)} as V;
}
export async function appendEntry(c:PoolClient,t:JournalTable,ctx:RequestContext,e:V,key:string,digest:string,invoiceReview?:V,disputeOpen?:V|null){
  const {sha256,...raw}=e,k=recordKey(t);
  const fields=['tenant_id','entity_id','job_id','branch_id','customer_id','record_id','id','revision','previous_revision','previous_sha256','actor','action','document_version_id','event','event_sha256','request_key','request_sha256'];
  const values=[ctx.tenantId,ctx.entityId,e.jobId,e.branchId,e.customerId,e[k],e.id,e.revision,e.revision===1?null:e.revision-1,e.previousSha256,e.actor,e.action,evidenceOf(e)?.versionId??null,raw,sha256,key,digest];
  if(t===invoiceTable){fields.push('native_version_id');values.push(e.data.source?.invoiceVersionId??null);}
  else{fields.push('invoice_review_id','invoice_review_sha256');values.push(invoiceReview!.id,invoiceReview!.sha256);}
  if(t===promiseTable){fields.push('dispute_open_id','dispute_open_sha256');values.push(disputeOpen?.id??null,disputeOpen?.sha256??null);}
  await c.query('INSERT INTO '+t+'('+fields.join(',')+') VALUES('+values.map((_,i)=>'$'+(i+1)).join(',')+')',values);
}
export async function replayId(c:PoolClient,t:JournalTable,now:RequestContext,job:V,key:string,digest:string){
  const r=(await c.query('SELECT record_id,id,job_id,request_sha256 FROM '+t+' WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
  if(!r)return null;if(r.job_id!==job.id||r.request_sha256!==digest)return fileConflict('This request key belongs to another collection record.');return r as V;
}
export async function journalPage(c:PoolClient,t:JournalTable,job:V,after:string|null,limit:number){
  const {rows}=await c.query('SELECT record_id FROM '+t+' WHERE job_id=$1 AND revision=1 AND ($2::uuid IS NULL OR record_id>$2) ORDER BY record_id LIMIT $3',[job.id,after,limit+1]);
  return {ids:rows.slice(0,limit).map(r=>r.record_id as string),nextAfterId:rows.length>limit?rows[limit-1]!.record_id:null};
}
