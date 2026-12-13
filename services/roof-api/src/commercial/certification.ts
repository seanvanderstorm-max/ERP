import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {estimateText,exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {eventFrom} from './progress-event.js';
import {access,current} from './schedule.js';

type V=Record<string,any>;
const permissions={prepare:'commercial-schedules:write',submit:'commercial-schedules:submit',accept:'commercial-schedules:review',return:'commercial-schedules:review'};
type Action=keyof typeof permissions;
const states={prepare:'draft',submit:'in_review',accept:'accepted',return:'returned'};
export function invalid(message:string):never{throw new ApiError('INVALID_REQUEST',400,message);}
export function conflict(message:string):never{throw new ApiError('REVISION_CONFLICT',409,message);}
export function integrity():never{throw new ApiError('CERTIFICATION_INTEGRITY',503,'The certification evidence could not be verified');}
export function requestKey(key:unknown):string{
 if(typeof key!=='string'||!key.trim()||key!==key.trim()||key.length>180||/[\x00-\x1f\x7f]/.test(key))return invalid('A valid Idempotency-Key is required');
 return key;
}
export async function lock(c:PoolClient,ctx:RequestContext){
 await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['production-scheduler',ctx.tenantId,ctx.entityId])]);
}
function source(row:V,id:string){
 const event=eventFrom(row,id),value=BigInt(event.retainage?.currentNetCents??event.totals.currentCents);
 if(event.action!=='accept')return integrity();
 return {progressRevision:event.revision as number,progressSha256:event.sha256 as string,applicationNumber:event.applicationNumber as number,
   throughDate:event.throughDate as string,scheduleRevision:event.scheduleRevision as number,netCents:String(value),eligibleCents:String(value>0n?value:0n)};
}
export function certEvent(row:V){
 const e=row.event;
 if(!e||e.contractId!==row.contract_id||e.progressRevision!==row.progress_revision||e.progressSha256!==row.progress_sha256||
   e.revision!==row.revision||e.actor!==row.actor||e.action!==row.action||e.state!==states[e.action as Action]||
   proposalHash({previousSha256:row.previous_sha256,event:e})!==row.event_sha256)return integrity();
 return {...e,sha256:row.event_sha256} as V;
}
export async function certificateState(c:PoolClient,id:string,revision:number){
 const app=(await c.query("SELECT * FROM roof_ops.commercial_progress_event WHERE contract_id=$1 AND revision=$2 AND action='accept'",[id,revision])).rows[0];
 if(!app)throw new ApiError('NOT_FOUND',404,'Accepted progress application unavailable');
 const from='SELECT * FROM roof_ops.commercial_certificate_event WHERE contract_id=$1 AND progress_revision=$2';
 const rows=(await c.query('('+from+' ORDER BY revision DESC LIMIT 1) UNION ALL ('+from+" AND action='accept' ORDER BY revision DESC LIMIT 1) ORDER BY revision DESC",[id,revision])).rows.map(certEvent);
 return {application:source(app,id),latest:rows[0]??null,effective:rows.find(r=>r.state==='accepted')??null};
}
export async function listCertification(pool:Pool,ctx:RequestContext,id:string,before:number|null){
 return withScope(pool,ctx,async c=>{
  await current(c,await access(c,ctx),id);
  const rows=(await c.query("SELECT * FROM roof_ops.commercial_progress_event WHERE contract_id=$1 AND action='accept' AND ($2::int IS NULL OR revision<$2) ORDER BY revision DESC LIMIT 26",[id,before])).rows;
  const items=rows.slice(0,25).map(row=>source(row,id));
  return {items,nextBeforeRevision:rows.length>25?items.at(-1)!.progressRevision:null};
 },'repeatable-read');
}
export async function certification(pool:Pool,ctx:RequestContext,id:string,n:number,before:number|null){
 return withScope(pool,ctx,async c=>{
  const now=await access(c,ctx),{active}=await current(c,now,id);
  const state=await certificateState(c,id,n);
  const rows=(await c.query('SELECT * FROM roof_ops.commercial_certificate_event WHERE contract_id=$1 AND progress_revision=$2 AND ($3::int IS NULL OR revision<$3) ORDER BY revision DESC LIMIT 26',[id,n,before])).rows;
  const history=rows.slice(0,25).map(certEvent);
  const item=state.latest;
  return {...state,history,nextBeforeRevision:rows.length>25?history.at(-1)!.revision:null,
   canPrepare:active&&item?.state!=='in_review'&&(!!state.effective||state.application.eligibleCents!=='0')&&now.grants.includes(permissions.prepare),
   canSubmit:active&&item?.state==='draft'&&now.grants.includes(permissions.submit),
   canReview:active&&item?.state==='in_review'&&item.preparedBy!==now.subject&&item.actor!==now.subject&&now.grants.includes(permissions.accept)};
 },'repeatable-read');
}
export async function saveCertification(pool:Pool,ctx:RequestContext,id:string,n:number,body:V,key:string){
 requestKey(key);
 if(!Object.hasOwn(permissions,body?.action))return invalid('Unknown certification action');
 const action=body.action as Action,keys=['action','progressSha256','expectedSha256','notes'];
 const adjustment=action==='prepare'&&Object.hasOwn(body,'replacesSha256');
 exact(body,action==='prepare'?[...keys,'certifiedCents','certificateDate','reference','certifier',...(adjustment?['replacesSha256','adjustmentReason']:[])]:keys);
 const notes=estimateText(body.notes,1000,true),requestHash=proposalHash({id,n,body});
 return withScope(pool,ctx,async c=>{
  const now=await access(c,ctx,permissions[action]); await lock(c,now);
  const {active}=await current(c,now,id);
  const replay=(await c.query('SELECT * FROM roof_ops.commercial_certificate_event WHERE actor=$1 AND request_key=$2',[now.subject,key])).rows[0];
  if(replay){
   if(replay.request_sha256!==requestHash)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'This key already identifies another command');
   return {event:certEvent(replay),replayed:true};
  }
  const {application,latest,effective}=await certificateState(c,id,n);
  if(!active||body.progressSha256!==application.progressSha256||body.expectedSha256!==(latest?.sha256??null))return conflict('Refresh the accepted application and certification before continuing');
  if(action==='prepare'&&((effective?.sha256??null)!==(body.replacesSha256??null)||adjustment!==!!effective))return conflict('Identify the currently accepted certificate before preparing an adjustment');
  if(action!=='prepare'&&effective&&(latest?.replacesSha256!==effective.sha256))return conflict('Refresh the accepted certificate before continuing');
  if(action==='prepare'?latest?.state==='in_review':action==='submit'?latest?.state!=='draft':latest?.state!=='in_review')return conflict('This action is unavailable for the current certificate');
  if((action==='accept'||action==='return')&&(latest!.preparedBy===now.subject||latest!.actor===now.subject))throw new ApiError('SEPARATE_REVIEWER_REQUIRED',403,'A different reviewer must decide the certificate');
  let facts=latest;
  if(action==='prepare'){
   const d=body.certificateDate;
   if(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d||d<application.throughDate||(effective&&d<effective.certificateDate)||d>new Date().toISOString().slice(0,10))return invalid('Use an evidence date from the application through date to today');
   if(typeof body.certifiedCents!=='string'||!/^(0|[1-9]\d{0,17})$/.test(body.certifiedCents)||(!effective&&body.certifiedCents==='0')||BigInt(body.certifiedCents)>BigInt(application.eligibleCents))return invalid('The revised certificate must fit the eligible net application value');
   if(effective&&body.certifiedCents===effective.certifiedCents)return invalid('An adjustment must change the certified amount');
   facts={...(effective?{replacesSha256:effective.sha256,previousCertifiedCents:effective.certifiedCents,adjustmentCents:String(BigInt(body.certifiedCents)-BigInt(effective.certifiedCents)),adjustmentReason:estimateText(body.adjustmentReason,1000,true)}:{}),certifiedCents:body.certifiedCents,certificateDate:d,reference:estimateText(body.reference,200,true),certifier:estimateText(body.certifier,200,true)};
  }
  // A later catch-up hold can lower the contract net below earlier individual period amounts.
  if((action==='prepare'||action==='accept')&&BigInt(facts!.certifiedCents)>BigInt(effective?.certifiedCents??'0')){
   const latestWork=(await c.query("SELECT * FROM roof_ops.commercial_progress_event WHERE contract_id=$1 AND action='accept' ORDER BY revision DESC LIMIT 1",[id])).rows[0];
   const basis=eventFrom(latestWork,id);
   const others=(await c.query(`SELECT coalesce(sum((event->>'certifiedCents')::numeric),0)::text AS amount
    FROM (SELECT DISTINCT ON (progress_revision) event FROM roof_ops.commercial_certificate_event
          WHERE contract_id=$1 AND progress_revision<>$2 AND action='accept' ORDER BY progress_revision,revision DESC) x`,[id,n])).rows[0];
   if(BigInt(others.amount)+BigInt(facts!.certifiedCents)>BigInt(basis.retainage?.netToDateCents??basis.totals.toDateCents))return conflict('The certified total would exceed the currently accepted cumulative net value');
  }
  const revision=(latest?.revision??0)+1;
  const event={contractId:id,progressRevision:n,progressSha256:application.progressSha256,revision,actor:now.subject,action,state:states[action],
   preparedBy:action==='prepare'?now.subject:latest!.preparedBy,certifiedCents:facts!.certifiedCents,certificateDate:facts!.certificateDate,reference:facts!.reference,
   certifier:facts!.certifier,...(facts?.replacesSha256?{replacesSha256:facts.replacesSha256,previousCertifiedCents:facts.previousCertifiedCents,adjustmentCents:facts.adjustmentCents,adjustmentReason:facts.adjustmentReason}:{}),notes,createdAt:new Date().toISOString()};
  const previousSha256=latest?.sha256??null,sha256=proposalHash({previousSha256,event});
  await c.query('INSERT INTO roof_ops.commercial_certificate_event(tenant_id,entity_id,contract_id,progress_revision,progress_sha256,revision,previous_revision,previous_sha256,event_sha256,actor,action,request_key,request_sha256,event) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',
   [ctx.tenantId,ctx.entityId,id,n,application.progressSha256,revision,latest?.revision??null,previousSha256,sha256,now.subject,action,key,requestHash,event]);
  return {event:{...event,sha256},replayed:false};
 });
}
