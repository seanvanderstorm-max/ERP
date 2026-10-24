import {randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {requireGrant} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {financeMember} from '../finance/service.js';
import {cashAccess} from '../cash/service.js';
import {payableAccess} from '../payables/service.js';
import {mapRow} from '../records/repository.js';
import {safeDatabaseError} from '../domain/errors.js';
import {stableJSON} from '../estimates/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {uuid} from '../production/calculation.js';
import {fail} from '../purchasing/issuance-contract.js';
import type {V} from '../material-receipts/calculation.js';
import {normalizeOpening,openingPacket,openingRetained,assertOpeningReview,assertOpeningAcceptable,exactOpening,kinds} from './packet.js';
import {openingReport} from './report.js';
export const actions=['create','update','submit','accept','reject','revise','void'] as const;
export const supplierDisclosures=['Synthetic development declaration; no production balance is represented.','Declared from the cited QuickBooks A/P evidence; the figures are not verified against QuickBooks by RoofUs.','Not posted to any ledger: no AP shadow journal is created or changed.','Not reconciled to any bank, vendor or external statement.','QuickBooks remains the authoritative book of record.','No payment, vendor notice or bill is created or sent.'];
export const disclosures=['Synthetic development declaration; no production balance is represented.','Declared from the cited QuickBooks evidence; the figures are not verified against QuickBooks by RoofUs.','Not posted to any ledger: no AR or cash shadow journal is created or changed.','Not reconciled to any bank, customer or external statement.','QuickBooks remains the authoritative book of record.','Customer statements prepared while this declaration is accepted show it beside retained movement; it remains declared, not posted, not verified and not delivered.','Not delivered to any customer; delivery requires a separately authorized contract.'];
/** Same member gate as statements: current financial membership, AR and cash shadow visibility and full entity branch authority. */
/** Ledger visibility per kind: customer openings need AR/cash shadow visibility; supplier openings need AP (payables + AP shadow) visibility. */
export function openingKindAccess(now:RequestContext,kind:string){if(kind==='supplier_opening'){payableAccess(now);requireGrant(now,'shadow:read');}else{cashAccess(now);requireGrant(now,'ar-shadow:read');requireGrant(now,'cash-shadow:read');}}
export const canSeeKind=(now:RequestContext,kind:string)=>{try{openingKindAccess(now,kind);return true;}catch{return false;}};
/** Current financial membership with full entity branch authority and openings:read; kind 'any' defers the ledger check to the records actually touched. */
export async function openingMember(c:PoolClient,ctx:RequestContext,grant:string,lock=true,kind='opening_balance'){const now=await financeMember(c,ctx,grant,lock);requireGrant(now,'openings:read');if(kind!=='any')openingKindAccess(now,kind);return now;}
async function row(c:PoolClient,id:string){const r=(await c.query('SELECT * FROM roof_ops.opening_record WHERE id=$1',[uuid(id)])).rows[0];if(!r)fail('NOT_FOUND',404,'Opening record not found');return mapRow(r) as V;}
// One entity-wide lock shared with the other financial modules serializes competing acceptances.
async function lock(c:PoolClient,ctx:RequestContext){await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);}
const text=(v:unknown)=>{if(typeof v!=='string'||v.length>4000||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)||!v.trim())fail('INVALID_OPENING',400,'A non-empty reason is required');return (v as string).trim();};
export async function openingRead(pool:Pool,ctx:RequestContext,kind:'list'|'get'|'versions'|'sources'|'report'|'export',q:V={}){return withScope(pool,ctx,async c=>{const now=await openingMember(c,ctx,kind==='export'?'openings:export':'openings:read',true,'any');const visible=kinds.filter(k=>canSeeKind(now,k));if(!visible.length)openingKindAccess(now,'opening_balance');
 if(kind==='sources')return {customers:visible.includes('opening_balance')?(await c.query('SELECT id,display_name name,revision FROM roof_ops.customer WHERE disabled_at IS NULL ORDER BY display_name,id')).rows:[],vendors:visible.includes('supplier_opening')?(await c.query("SELECT id,data->>'name' AS name,revision FROM roof_ops.purchase_record WHERE kind='vendor' AND state='active' AND branch_id=ANY($1::uuid[]) ORDER BY data->>'name',id",[now.branchIds])).rows:[],kinds:visible,today:new Date().toISOString().slice(0,10)};
 if(kind==='list')return {records:(await c.query('SELECT id,kind,state,data,revision,prepared_by,reviewed_by,effective_revision,created_at,updated_at FROM roof_ops.opening_record WHERE kind=ANY($1::text[]) ORDER BY created_at,id',[visible])).rows.map(mapRow)};
 if(kind==='report'){await lock(c,now);return openingReport(c,visible);}
 const r=await row(c,q.id);openingKindAccess(now,r.kind);const retained=await openingRetained(c,r);if(kind==='versions')return {records:(await c.query('SELECT * FROM roof_ops.opening_version WHERE record_id=$1 ORDER BY number',[r.id])).rows.map(mapRow)};
 if(kind==='export'){if(r.state!=='accepted'||!retained.effective)fail('OPENING_NOT_ACCEPTED',409,'Only an independently accepted declaration can be exported');const eff=retained.effective!,sn=eff.snapshot,p=sn.packet;
  return {purpose:p.purpose,bookAuthority:'quickbooks',productionPosting:false,declaration:{purpose:p.purpose,bookAuthority:p.bookAuthority,kind:sn.kind,title:sn.data.title,asOf:p.asOf,declaredOnly:true,verified:false,postedToLedger:false,externallyReconciled:false,statementsUseOpenings:p.statementsUseOpenings===true,productionBalance:false,delivered:false,preparedBy:sn.preparedBy,reviewedBy:sn.reviewedBy,reviewNotes:sn.reviewNotes,acceptedRevision:sn.effectiveRevision,acceptedVersionId:eff.versionId,acceptedSha256:eff.sha256,basisSha256:p.basisSha256,totals:p.totals,control:p.control,...(p.customers?{customers:p.customers}:{vendors:p.vendors}),lines:p.lines,overlap:p.overlap,notes:sn.data.notes,disclosures:r.kind==='supplier_opening'?supplierDisclosures:disclosures},record:r,versions:(await c.query('SELECT * FROM roof_ops.opening_version WHERE record_id=$1 ORDER BY number',[r.id])).rows.map(mapRow)};}
 return {...r,sha256:proposalHash(r)};});}
export async function openingCommand(pool:Pool,ctx:RequestContext,action:string,input:V,key:string,id?:string,expected?:number){const grant='openings:'+(['accept','reject'].includes(action)?'review':'write');requireGrant(ctx,grant);
 if(!(actions as readonly string[]).includes(action)||typeof key!=='string'||!key||key.trim()!==key||key.length>180||/[\x00-\x1f\x7f]/.test(key))fail('INVALID_OPENING',400,'Supported action and stable command key required');
 if(action!=='create'){uuid(id);if(!Number.isSafeInteger(expected)||expected!<1)fail('INVALID_OPENING',400,'Positive If-Match revision required');}
 exactOpening(input,action==='create'?['kind','data']:action==='update'?['data']:['reason',...(action==='accept'?['sha256']:[])]);
 const p:V={...input,...(input.reason!==undefined?{reason:text(input.reason)}:{})};if(action==='accept'&&!/^[a-f0-9]{64}$/.test(p.sha256))fail('INVALID_OPENING',400,'Exact reviewed hash required');
 const hash=proposalHash({action,id:id??null,expected:expected??null,p});
 for(let attempt=0;;attempt++)try{return await withScope(pool,ctx,async c=>{const now=await openingMember(c,ctx,grant,true,'any');await lock(c,now);
  const replay=(await c.query('SELECT * FROM roof_ops.opening_command WHERE subject=$1 AND key=$2',[ctx.subject,key])).rows[0];if(replay){if(replay.request_hash!==hash)fail('IDEMPOTENCY_CONFLICT',409,'Command key belongs to different input');const rr=await row(c,replay.record_id);openingKindAccess(now,rr.kind);await openingRetained(c,rr);return {result:replay.response,replayed:true};}
  const r=action==='create'?null:await row(c,id!);if(r){openingKindAccess(now,r.kind);await openingRetained(c,r);if(r.revision!==expected)fail('REVISION_CONFLICT',409,'Opening record changed');}
  const kind=r?.kind??p.kind;if(!kinds.includes(kind))fail('INVALID_OPENING',400,'Supported opening kind required');openingKindAccess(now,kind);
  let data=r?.data,packet=r?.packet,state=r?.state??'draft',preparedBy=r?.preparedBy??ctx.subject,reviewedBy=r?.reviewedBy??null,reviewNotes=r?.reviewNotes??'',effectiveRevision=r?.effectiveRevision??null;
  if(action==='create'||action==='update'){if(r&&r.state!=='draft')fail('OPENING_FROZEN',409,'Explicitly revise before editing');data=normalizeOpening(kind,p.data);packet=await openingPacket(c,now,kind,data);if(!r||stableJSON(data)!==stableJSON(r.data)||stableJSON(packet)!==stableJSON(r.packet))preparedBy=ctx.subject;reviewedBy=null;reviewNotes='';}
  else if(action==='void'){if(!['draft','in_review'].includes(state))fail('OPENING_FROZEN',409,'Only unaccepted declarations may be voided');state='voided';}
  else if(action==='revise'||action==='reject'){if(action==='reject'?state!=='in_review':!['accepted','in_review'].includes(state))fail('INVALID_STATE',409,'Opening record cannot be reopened');state='draft';reviewedBy=null;reviewNotes=p.reason;}
  else{if(state!==(action==='submit'?'draft':'in_review'))fail('INVALID_STATE',409,'Opening record is not ready for this action');
   const fresh=await openingPacket(c,now,kind,data,true);assertOpeningReview(data,fresh);if(stableJSON(fresh)!==stableJSON(packet))fail('OPENING_SOURCES_CHANGED',409,'Customers or shadow ledger activity changed; prepare a fresh basis and review it independently');
   if(action==='accept'){if(proposalHash(r)!==p.sha256)fail('PREVIEW_CONFLICT',409,'Acknowledge the exact reviewed snapshot');if(ctx.subject===preparedBy)fail('SEPARATE_REVIEWER_REQUIRED',403,'A different reviewer must accept');assertOpeningAcceptable(fresh);
    if((await c.query("SELECT id FROM roof_ops.opening_record WHERE state='accepted' AND kind=$2 AND id<>$1",[r!.id,kind])).rowCount)fail('OPENING_ALREADY_ACCEPTED',409,'Another opening declaration is accepted; reopen it before accepting a replacement');
    state='accepted';reviewedBy=ctx.subject;reviewNotes=p.reason;effectiveRevision=r!.revision+1;}else{state='in_review';reviewedBy=null;}}
  const recordId=r?.id??randomUUID();if(!r)await c.query('INSERT INTO roof_ops.opening_record(tenant_id,entity_id,id,kind,state,data,packet,prepared_by,revision) VALUES($1,$2,$3,$4,$5,$6,$7,$8,1)',[ctx.tenantId,ctx.entityId,recordId,kind,state,data,packet,preparedBy]);else await c.query('UPDATE roof_ops.opening_record SET state=$2,data=$3,packet=$4,prepared_by=$5,reviewed_by=$6,review_notes=$7,effective_revision=$8,revision=revision+1,updated_at=clock_timestamp() WHERE id=$1',[recordId,state,data,packet,preparedBy,reviewedBy,reviewNotes,effectiveRevision]);
  const after=await row(c,recordId),versionId=randomUUID(),result={record:after,versionId};
  await c.query('INSERT INTO roof_ops.opening_version(tenant_id,entity_id,id,record_id,number,action,reason,actor,request_id,snapshot,snapshot_sha256) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[ctx.tenantId,ctx.entityId,versionId,recordId,after.revision,action,p.reason??'',ctx.subject,ctx.requestId,after,proposalHash(after)]);
  await c.query('INSERT INTO roof_ops.opening_command(tenant_id,entity_id,subject,key,request_hash,record_id,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[ctx.tenantId,ctx.entityId,ctx.subject,key,hash,recordId,result]);return {result,replayed:false};});}catch(e){if(attempt<2&&['40001','40P01'].includes((e as V).code))continue;throw safeDatabaseError(e);}}
