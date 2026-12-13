import {randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {requireGrant} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {bankReviewMember} from '../bank-reviews/service.js';
import {bankReviewRetained} from '../bank-reviews/packet.js';
import {bankPreparationRetained} from '../bank-preparation/packet.js';
import {financeRetained} from '../finance/packet.js';
import {mapRow} from '../records/repository.js';
import {safeDatabaseError} from '../domain/errors.js';
import {exact,estimateText} from '../estimates/calculation.js';
import {stableJSON} from '../estimates/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {uuid} from '../production/calculation.js';
import {fail} from '../purchasing/issuance-contract.js';
import type {V} from '../material-receipts/calculation.js';
import {normalizeBankAdjustment,kinds} from './calculation.js';
import {bankAdjustmentPacket,bankAdjustmentRetained,assertBankAdjustmentReview} from './packet.js';

export const actions=['create','update','submit','accept','reject','revise','void'] as const;
export async function bankAdjustmentMember(c:PoolClient,ctx:RequestContext,grant:string,lock=true){
 const now=await bankReviewMember(c,ctx,grant,lock);
 requireGrant(now,'bank-adjustments:read');
 return now;
}
async function row(c:PoolClient,id:string){
 const raw=(await c.query('SELECT * FROM roof_ops.bank_adjustment_record WHERE id=$1',[uuid(id)])).rows[0];
 if(!raw)fail('NOT_FOUND',404,'Bank adjustment record not found');
 return mapRow(raw) as V;
}
async function lock(c:PoolClient,ctx:RequestContext){await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);}
export async function bankAdjustmentPrivateVisibility(c:PoolClient,ctx:RequestContext,...records:V[]){
 const active=new Set((await c.query('SELECT id FROM roof_ops.branch WHERE disabled_at IS NULL')).rows.map(r=>String(r.id)));
 for(const r of records){
  if(!r||!r.packet)fail('BANK_ADJUSTMENT_INTEGRITY',503,'Retained bank adjustment private proof references are missing');
  // A refreshed outer proof can name a job's new branch while the immutable
  // source/predecessor pin still contains its original private proof snapshot.
  // Inspect all nested packet objects, not only the current flattened proof list.
  const pending:unknown[]=[r],seen=new Set<object>();let nodes=0;
  while(pending.length){
   const value=pending.pop();if(value===null||typeof value!=='object'||seen.has(value))continue;
   seen.add(value);if(++nodes>1000000)fail('BANK_ADJUSTMENT_INTEGRITY',503,'Retained private proof graph exceeds its bounded traversal');
   const object=value as V;
   if(Object.hasOwn(object,'journalEvidence'))requireGrant(ctx,'bank-adjustment-shadow:read');
   if(Object.hasOwn(object,'packet')){
    const packet=object.packet;
    if(!packet||!Array.isArray(packet.documents)||!Array.isArray(packet.sourceProofs))fail('BANK_ADJUSTMENT_INTEGRITY',503,'Retained bank adjustment private proof references are missing');
    for(const d of [...packet.documents,...packet.sourceProofs]){
     if(!d||typeof d.branchId!=='string'||!active.has(d.branchId)||!ctx.branchIds.includes(d.branchId))fail('FORBIDDEN',403,'Current active branch access is required for every retained private evidence item');
     requireGrant(ctx,'documents:read',d.branchId);
    }
   }
   for(const child of Object.values(object))if(child!==null&&typeof child==='object')pending.push(child);
  }
 }
}
async function versions(c:PoolClient,ctx:RequestContext,id:string){const rows=(await c.query('SELECT * FROM roof_ops.bank_adjustment_version WHERE record_id=$1 ORDER BY number',[id])).rows;await bankAdjustmentPrivateVisibility(c,ctx,...rows.map(v=>v.snapshot));return rows;}
async function replayVersion(c:PoolClient,ctx:RequestContext,current:V,response:V){
 const v=(await c.query('SELECT * FROM roof_ops.bank_adjustment_version WHERE id=$1',[response?.versionId])).rows[0];
 if(!v||v.record_id!==current.id||v.actor!==ctx.subject||proposalHash(v.snapshot)!==v.snapshot_sha256||stableJSON(v.snapshot)!==stableJSON(response?.record))fail('BANK_ADJUSTMENT_INTEGRITY',503,'Bank adjustment replay differs from immutable history');
}
export const disclosures=[
 'Synthetic proposed-only bank adjustment preparation. QuickBooks remains authoritative.',
 'Independent local acceptance records review of the exact proposed basis; it never posts or clears an item.',
 'Existing journals, balances, outstanding items and source exception classifications remain unchanged.',
 'Controller accounting review is required before any separate external accounting action.',
 'This JSON is not a verified QuickBooks import format and is never sent to an accounting provider.',
 'No bank connection, payment, bank clearance, external reconciliation, production posting or period close occurs.'
];

export async function bankAdjustmentRead(pool:Pool,ctx:RequestContext,kind:'list'|'get'|'versions'|'sources'|'export'|'handoff',q:V={}){
 return withScope(pool,ctx,async c=>{
  const now=await bankAdjustmentMember(c,ctx,['export','handoff'].includes(kind)?'bank-adjustments:export':'bank-adjustments:read');
  if(kind==='handoff')await lock(c,now);
  if(kind==='sources'||kind==='list'){
   const records=[];
   for(const raw of (await c.query('SELECT * FROM roof_ops.bank_adjustment_record ORDER BY created_at,id')).rows){
    const r=mapRow(raw) as V,retained=await bankAdjustmentRetained(c,r);
    await bankAdjustmentPrivateVisibility(c,now,r);
    records.push({...r,sha256:proposalHash(r),effectiveVersionId:retained.effective?.versionId??null});
   }
   if(kind==='list')return {records};
   const reviews=[];
   for(const raw of (await c.query("SELECT r.* FROM roof_ops.bank_review_record r WHERE r.state='accepted' AND NOT EXISTS(SELECT 1 FROM roof_ops.bank_review_record successor WHERE successor.state<>'voided' AND successor.data->>'previousReviewId'=r.id::text) ORDER BY r.created_at,r.id")).rows){
    const r=mapRow(raw) as V,retained=await bankReviewRetained(c,r);
    await bankAdjustmentPrivateVisibility(c,now,r);
    reviews.push({...r,sha256:proposalHash(r),effectiveVersionId:retained.effective?.versionId??null});
   }
   const finance=[];
   for(const raw of (await c.query("SELECT * FROM roof_ops.finance_record WHERE state='accepted' AND kind IN('profile','chart','period') ORDER BY created_at,id")).rows){
    const r=mapRow(raw) as V,retained=await financeRetained(c,r);await bankAdjustmentPrivateVisibility(c,now,r);
    finance.push({...r,sha256:proposalHash(r),effectiveVersionId:retained.effective?.versionId??null});
   }
   const bankPolicies=[];
   for(const raw of (await c.query("SELECT * FROM roof_ops.bank_preparation_record WHERE state='accepted' AND kind='policy' ORDER BY created_at,id")).rows){
    const r=mapRow(raw) as V,retained=await bankPreparationRetained(c,r);await bankAdjustmentPrivateVisibility(c,now,r);
    bankPolicies.push({...r,sha256:proposalHash(r),effectiveVersionId:retained.effective?.versionId??null});
   }
   return {records,reviews,finance,bankPolicies,today:new Date().toISOString().slice(0,10)};
  }
  const r=await row(c,q.id),retained=await bankAdjustmentRetained(c,r);
  await bankAdjustmentPrivateVisibility(c,now,r);
  if(kind==='versions')return {records:(await versions(c,now,r.id)).map(mapRow)};
  if(kind==='handoff'){
   if(r.kind!=='adjustment'||r.state!=='accepted'||!retained.effective)fail('BANK_ADJUSTMENT_NOT_ACCEPTED',409,'Only a current independently accepted adjustment may be handed off');
   const eff=retained.effective!,s=eff.snapshot;
   await bankAdjustmentPrivateVisibility(c,now,s);
   let fresh:V;
   try{fresh=await bankAdjustmentPacket(c,now,s.kind,s.data,true,s.id);assertBankAdjustmentReview(s.kind,s.data,fresh);}
   catch(error){if([400,409,422].includes((error as V)?.status))fail('BANK_ADJUSTMENT_HANDOFF_STALE',409,'The accepted proposal basis changed; explicitly correct and independently review it before accounting handoff');throw error;}
   await bankAdjustmentPrivateVisibility(c,now,{packet:fresh!});
   if(stableJSON(fresh!)!==stableJSON(s.packet))fail('BANK_ADJUSTMENT_HANDOFF_STALE',409,'The accepted proposal basis changed; explicitly correct and independently review it before accounting handoff');
   return {purpose:'synthetic_bank_adjustment',status:'proposed_unposted',auditOnly:false,bookAuthority:'quickbooks',productionPosting:false,bankConnected:false,bankClearanceVerified:false,externallyReconciled:false,externalRelease:false,manualReviewRequired:true,quickBooksImportFormatVerified:false,
    reference:s.data.reference,accountingDate:s.data.accountingDate,source:{review:s.packet.review,originImport:s.packet.originImport,item:s.packet.item,disposition:s.packet.disposition,policy:s.packet.policy,period:s.packet.period,profile:s.packet.profile,chart:s.packet.chart,bankPolicy:s.packet.bankPolicy},rows:s.packet.calculation.rows,totals:{debitCents:s.packet.calculation.debitCents,creditCents:s.packet.calculation.creditCents,bankMovementCents:s.packet.calculation.bankMovementCents},
    acceptance:{recordId:s.id,acceptedRevision:s.effectiveRevision,acceptedVersionId:eff.versionId,acceptedSha256:eff.sha256,acceptedAt:s.updatedAt,preparedBy:s.preparedBy,reviewedBy:s.reviewedBy,reviewNotes:s.reviewNotes},preparation:{...s.packet,title:s.data.title,notes:s.data.notes},disclosures};
  }
  if(kind==='export'){
   if(!retained.effective)fail('BANK_ADJUSTMENT_NOT_ACCEPTED',409,'An independently accepted historical bank adjustment basis is required for audit export');
   const eff=retained.effective!,s=eff.snapshot;
   await bankAdjustmentPrivateVisibility(c,now,s);
   return {purpose:'synthetic_bank_adjustment',auditOnly:true,currentAccountingHandoff:false,bookAuthority:'quickbooks',productionPosting:false,bankConnected:false,paymentReleased:false,bankClearanceVerified:false,externallyReconciled:false,externalRelease:false,manualReviewRequired:true,quickBooksImportFormatVerified:false,
    preparation:{...s.packet,kind:s.kind,title:s.data.title,notes:s.data.notes,preparedBy:s.preparedBy,reviewedBy:s.reviewedBy,reviewNotes:s.reviewNotes,preparationReviewed:true,acceptedRevision:s.effectiveRevision,acceptedVersionId:eff.versionId,acceptedSha256:eff.sha256,disclosures},
    record:r,versions:(await versions(c,now,r.id)).map(mapRow)};
  }
  return {...r,sha256:proposalHash(r)};
 });
}

export async function bankAdjustmentCommand(pool:Pool,ctx:RequestContext,action:string,input:V,key:string,id?:string,expected?:number){
 const grant='bank-adjustments:'+(['accept','reject'].includes(action)?'review':'write');
 requireGrant(ctx,grant);
 if(!(actions as readonly string[]).includes(action)||typeof key!=='string'||!key||key.trim()!==key||key.length>180||/[\x00-\x1f\x7f]/.test(key))fail('INVALID_BANK_ADJUSTMENT',400,'Supported action and stable command key required');
 if(action!=='create'){id=uuid(id);if(!Number.isSafeInteger(expected)||expected!<1)fail('INVALID_BANK_ADJUSTMENT',400,'Positive If-Match revision required');}
 exact(input,action==='create'?['kind','data']:action==='update'?['data']:['reason',...(action==='accept'?['sha256']:[])]);
 const p:V={...input,...(input.reason!==undefined?{reason:estimateText(input.reason,4000,true)}:{})};
 if(action==='accept'&&!/^[a-f0-9]{64}$/.test(p.sha256))fail('INVALID_BANK_ADJUSTMENT',400,'Exact reviewed hash required');
 const hash=proposalHash({action,id:id??null,expected:expected??null,p});
 for(let attempt=0;;attempt++)try{return await withScope(pool,ctx,async c=>{
  const now=await bankAdjustmentMember(c,ctx,grant);await lock(c,now);
  const replay=(await c.query('SELECT * FROM roof_ops.bank_adjustment_command WHERE subject=$1 AND key=$2',[ctx.subject,key])).rows[0];
  if(replay){
   if(replay.request_hash!==hash)fail('IDEMPOTENCY_CONFLICT',409,'Command key belongs to different input');
   const current=await row(c,replay.record_id);await bankAdjustmentRetained(c,current);await replayVersion(c,now,current,replay.response);
   await bankAdjustmentPrivateVisibility(c,now,current,replay.response.record);
   return {result:replay.response,replayed:true};
  }
  const r=action==='create'?null:await row(c,id!);
  if(r){await bankAdjustmentRetained(c,r);await bankAdjustmentPrivateVisibility(c,now,r);if(r.revision!==expected)fail('REVISION_CONFLICT',409,'Bank adjustment record changed');}
  const kind=r?.kind??p.kind;
  if(!(kinds as readonly string[]).includes(kind))fail('INVALID_BANK_ADJUSTMENT',400,'Supported bank adjustment kind required');
  let data=r?.data,packet=r?.packet,state=r?.state??'draft',preparedBy=r?.preparedBy??ctx.subject,reviewedBy=r?.reviewedBy??null,reviewNotes=r?.reviewNotes??'',effectiveRevision=r?.effectiveRevision??null;
  if(action==='create'||action==='update'){
   if(r&&r.state!=='draft')fail('BANK_ADJUSTMENT_FROZEN',409,'Explicitly revise before editing');
   data=normalizeBankAdjustment(kind,p.data);
   const identity=kind==='policy'?['bankPolicyId','profileId','chartId','periodId']:['itemKey'];
   if(r&&identity.some(k=>stableJSON(data[k])!==stableJSON(r.data[k])))fail('BANK_ADJUSTMENT_IDENTITY',409,'Retain this policy lineage or canonical origin item; prepare a new record for another identity');
   packet=await bankAdjustmentPacket(c,now,kind,data,false,r?.id??null);
   await bankAdjustmentPrivateVisibility(c,now,{packet});
   if(!r||stableJSON(data)!==stableJSON(r.data)||stableJSON(packet)!==stableJSON(r.packet))preparedBy=ctx.subject;
   reviewedBy=null;reviewNotes='';
  }else if(action==='void'){
   if(!['draft','in_review'].includes(state)||effectiveRevision)fail('BANK_ADJUSTMENT_FROZEN',409,'Only unaccepted bank adjustments may be voided');
   state='voided';
  }else if(action==='revise'||action==='reject'){
   if(action==='reject'?state!=='in_review':!['accepted','in_review'].includes(state))fail('INVALID_STATE',409,'Bank adjustment cannot be reopened');
   state='draft';reviewedBy=null;reviewNotes=p.reason;
  }else{
   if(state!==(action==='submit'?'draft':'in_review'))fail('INVALID_STATE',409,'Bank adjustment is not ready for this action');
   const fresh=await bankAdjustmentPacket(c,now,kind,data,true,r?.id??null);assertBankAdjustmentReview(kind,data,fresh);
   if(stableJSON(fresh)!==stableJSON(packet))fail('BANK_ADJUSTMENT_SOURCES_CHANGED',409,'Underlying policy, import, evidence or ledger changed; refresh the draft basis and review it independently');
   if(action==='accept'){
    if(proposalHash(r)!==p.sha256)fail('PREVIEW_CONFLICT',409,'Acknowledge the exact reviewed snapshot');
    if(ctx.subject===preparedBy)fail('SEPARATE_REVIEWER_REQUIRED',403,'A different reviewer must accept');
    state='accepted';reviewedBy=ctx.subject;reviewNotes=p.reason;effectiveRevision=r!.revision+1;
   }else{state='in_review';reviewedBy=null;}
  }
  const recordId=r?.id??randomUUID();
  if(!r)await c.query('INSERT INTO roof_ops.bank_adjustment_record(tenant_id,entity_id,id,kind,state,data,packet,prepared_by,revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8,1)',[ctx.tenantId,ctx.entityId,recordId,kind,state,data,packet,preparedBy]);
  else await c.query('UPDATE roof_ops.bank_adjustment_record SET state=$2,data=$3,packet=$4,prepared_by=$5,reviewed_by=$6,review_notes=$7,effective_revision=$8,revision=revision+1,updated_at=clock_timestamp() WHERE id=$1',[recordId,state,data,packet,preparedBy,reviewedBy,reviewNotes,effectiveRevision]);
  const after=await row(c,recordId),versionId=randomUUID(),result={record:after,versionId};
  await c.query('INSERT INTO roof_ops.bank_adjustment_version(tenant_id,entity_id,id,record_id,number,action,reason,actor,request_id,snapshot,snapshot_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[ctx.tenantId,ctx.entityId,versionId,recordId,after.revision,action,p.reason??'',ctx.subject,ctx.requestId,after,proposalHash(after)]);
  await c.query('INSERT INTO roof_ops.bank_adjustment_command(tenant_id,entity_id,subject,key,request_hash,record_id,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[ctx.tenantId,ctx.entityId,ctx.subject,key,hash,recordId,result]);
  return {result,replayed:false};
 });}catch(e){if(attempt<2&&['40001','40P01'].includes((e as V).code))continue;throw safeDatabaseError(e);}
}
