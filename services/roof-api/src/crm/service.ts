import {createHash,randomUUID} from 'node:crypto';
import {leadListColumns} from './lead-list.js';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {mapRow} from '../records/repository.js';

type Values=Record<string,any>;
const stages=['new','contacted','qualified','won','lost'];
const fields:Record<string,string>={title:'title',source:'source',ownerId:'owner_id',stageCode:'stage_code',qualificationNote:'qualification_note',lossReason:'loss_reason',nextAction:'next_action',dueDate:'due_date'};
const scope=(ctx:RequestContext)=>[ctx.tenantId,ctx.entityId];
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
function uuid(value:unknown){if(typeof value!=='string'||!uuidPattern.test(value))invalid('UUID required');return String(value).toLowerCase();}
function text(value:unknown,max:number,required=false){if(typeof value!=='string'||value.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value)||required&&!value.trim())invalid('Invalid or missing text');return (value as string).trim();}
function validate(input:Values,create=false){
 if(!input||Array.isArray(input)||typeof input!=='object')invalid('Object required');
 const allowed=create?[...Object.keys(fields),'branchId','customerId','propertyId','duplicateOfId']:[...Object.keys(fields),'reopen'];
 if(!Object.keys(input).length||Object.keys(input).some(k=>!allowed.includes(k)))invalid('Invalid lead fields');
 const p:Values={};
 for(const [k,v] of Object.entries(input)){
  if(['ownerId','branchId','customerId','propertyId','duplicateOfId'].includes(k))p[k]=uuid(v);
  else if(k==='reopen'){if(v!==true)invalid('Explicit reopening required');p[k]=true;}
  else if(k==='stageCode'){if(!stages.includes(String(v)))invalid('Invalid stage');p[k]=v;}
  else if(k==='dueDate'){
   if(v!==null&&(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!v.startsWith('20')||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v))invalid('Use a valid date between 2000 and 2099');p[k]=v;
  }else p[k]=text(v,k==='title'?200:k==='source'?100:k==='nextAction'?500:k==='lossReason'?2000:4000,['title','source'].includes(k));
 }
 if(create){for(const k of ['title','source','ownerId','branchId','customerId','propertyId'])if(!p[k])invalid('Required lead field missing');p.stageCode??='new';p.qualificationNote??='';p.lossReason??='';p.nextAction??='';p.dueDate??=null;}
 return p;
}
async function fetchLead(c:PoolClient,ctx:RequestContext,id:string,lock=false):Promise<Values>{
 const r=await c.query(`SELECT *,to_char(due_date,'YYYY-MM-DD') AS due_date FROM roof_ops.lead WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 AND branch_id=ANY($4::uuid[])${lock?' FOR UPDATE':''}`,[...scope(ctx),uuid(id),ctx.branchIds]);
 if(!r.rowCount)throw new ApiError('NOT_FOUND',404,'Lead not found');return mapRow(r.rows[0]);
}
async function relationships(c:PoolClient,ctx:RequestContext,p:Values,action:string){
 requireGrant(ctx,action,p.branchId);
 const r=await c.query(`SELECT p.id FROM roof_ops.property p JOIN roof_ops.customer c ON c.tenant_id=p.tenant_id AND c.entity_id=p.entity_id AND c.id=p.customer_id JOIN roof_ops.branch b ON b.tenant_id=p.tenant_id AND b.entity_id=p.entity_id AND b.id=$5 WHERE p.tenant_id=$1 AND p.entity_id=$2 AND p.id=$3 AND p.customer_id=$4 AND c.disabled_at IS NULL AND b.disabled_at IS NULL FOR SHARE OF p,c`,[...scope(ctx),p.propertyId,p.customerId,p.branchId]);
 const owner=await c.query(`SELECT id FROM roof_ops.identity_member WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 AND $4=ANY(branch_ids) AND 'leads:read'=ANY(grants) AND disabled_at IS NULL`,[...scope(ctx),p.ownerId,p.branchId]);
 if(!r.rowCount||!owner.rowCount)throw new ApiError('INVALID_RELATIONSHIP',422,'Active customer, property, branch and permitted owner required');
 const stage=await c.query('SELECT enabled FROM roof_ops.lead_stage WHERE tenant_id=$1 AND entity_id=$2 AND code=$3 FOR SHARE',[...scope(ctx),p.stageCode]);
 if(!stage.rows[0]?.enabled)throw new ApiError('INVALID_STAGE',422,'Choose an enabled stage');
 if(['qualified','won'].includes(p.stageCode)&&!p.qualificationNote)throw new ApiError('QUALIFICATION_REQUIRED',422,'Qualification note required');
 if(p.stageCode==='lost'&&!p.lossReason)throw new ApiError('LOSS_REASON_REQUIRED',422,'Loss reason required');
 if(['won','lost'].includes(p.stageCode)&&(p.nextAction||p.dueDate))throw new ApiError('CLOSED_FOLLOWUP',422,'Clear the next action and due date before closing');
 if(p.dueDate&&!p.nextAction)throw new ApiError('FOLLOWUP_REQUIRED',422,'A due date requires a next action');
}
async function candidates(c:PoolClient,ctx:RequestContext,p:Values){
 requireGrant(ctx,'leads:read',p.branchId);
 return (await c.query(`SELECT id,title,stage_code,revision FROM roof_ops.lead WHERE tenant_id=$1 AND entity_id=$2 AND branch_id=$3 AND customer_id=$4 AND property_id=$5 AND stage_code NOT IN('won','lost') ORDER BY id LIMIT 100`,[...scope(ctx),p.branchId,p.customerId,p.propertyId])).rows.map(mapRow);
}
async function history(c:PoolClient,ctx:RequestContext,action:string,before:Values|null,after:Values,note='',stage=false,contact?:{channel:string;outcome:string},correctsId?:string){
 const id=randomUUID();await c.query('INSERT INTO roof_ops.lead_activity(tenant_id,entity_id,id,lead_id,stage_code,action,note,actor,request_id,before_snapshot,after_snapshot,contact_channel,contact_outcome,corrects_contact_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',[...scope(ctx),id,stage?null:after.id,stage?after.code:null,action,note,ctx.subject,ctx.requestId,before,after,contact?.channel??null,contact?.outcome??null,correctsId??null]);return id;
}
export async function crmRead(pool:Pool,ctx:RequestContext,kind:'stages'|'owners'|'leads'|'lead'|'activities'|'duplicates',query:Values={}){
 requireGrant(ctx,'leads:read');
 return withScope(pool,ctx,async c=>{
  if(kind==='stages')return {records:(await c.query('SELECT * FROM roof_ops.lead_stage ORDER BY position,code')).rows.map(mapRow)};
  if(kind==='owners')return {records:(await c.query(`SELECT id,provider_subject AS label,branch_ids FROM roof_ops.identity_member WHERE tenant_id=$1 AND entity_id=$2 AND disabled_at IS NULL AND 'leads:read'=ANY(grants) AND branch_ids && $3::uuid[] ORDER BY id`,[...scope(ctx),ctx.branchIds])).rows.map(r=>({id:r.id,label:r.label,branchIds:r.branch_ids.filter((b:string)=>ctx.branchIds.includes(b))}))};
  if(kind==='duplicates')return {records:await candidates(c,ctx,{customerId:uuid(query.customerId),propertyId:uuid(query.propertyId),branchId:uuid(query.branchId)})};
  if(kind==='lead')return fetchLead(c,ctx,query.id);
  if(kind==='activities'){
   await fetchLead(c,ctx,query.id);const after=Number(query.afterRevision??0),limit=Number(query.limit??100);
   if(!Number.isSafeInteger(after)||after<0||!Number.isSafeInteger(limit)||limit<1||limit>100)invalid('Invalid history pagination');
   const r=await c.query(`SELECT * FROM roof_ops.lead_activity WHERE lead_id=$1 AND (after_snapshot->>'revision')::integer>$2 ORDER BY (after_snapshot->>'revision')::integer LIMIT $3`,[query.id,after,limit+1]);
   const records=r.rows.slice(0,limit).map(mapRow);return {records,nextRevision:r.rows.length>limit?(records.at(-1)!.afterSnapshot as Values).revision:null};
  }
  const limit=Number(query.limit??100);if(!Number.isInteger(limit)||limit<1||limit>100)invalid('Invalid list limit');
  if(query.afterId)uuid(query.afterId);
  const r=await c.query(`SELECT ${leadListColumns} FROM roof_ops.lead l WHERE l.branch_id=ANY($1::uuid[]) AND ($2::uuid IS NULL OR l.id>$2) ORDER BY l.id LIMIT $3`,[ctx.branchIds,query.afterId??null,limit+1]);
  const records=r.rows.slice(0,limit).map(mapRow);return {records,nextCursor:r.rows.length>limit?records.at(-1)!.id:null};
 });
}
export async function crmCommand(pool:Pool,ctx:RequestContext,action:'create'|'update'|'note'|'contact'|'contact.correct'|'callback.offer'|'callback.accept'|'callback.cancel'|'callback.reschedule'|'stage.configure',input:Values,key:string,id?:string,revision?:number){
 const grant=action==='stage.configure'?'leads:configure':action==='create'?'leads:create':'leads:update';requireGrant(ctx,grant);requireGrant(ctx,'leads:read');
 if(typeof key!=='string'||!key.trim()||key.length>200||key.trim()!==key||/[\x00-\x1f\x7f]/.test(key))invalid('Valid Idempotency-Key required');
 if(action!=='create'&&(!Number.isSafeInteger(revision)||revision!<1))invalid('Positive If-Match revision required');
 let p:Values;
 if(action==='stage.configure'){
  if(!stages.includes(String(id))||!input||Object.keys(input).sort().join(',')!=='enabled,label,position'||typeof input.enabled!=='boolean'||!Number.isInteger(input.position)||input.position<0||input.position>1000)invalid('Invalid stage settings');
  p={label:text(input.label,80,true),position:input.position,enabled:input.enabled};
 }else if(action==='callback.reschedule'){
  if(!input||Object.keys(input).sort().join(',')!=='dueDate,reason,timeZone')invalid('A new date, time zone and reason are required');
  const dueDate=validate({dueDate:input.dueDate}).dueDate;
  if(!dueDate||typeof input.timeZone!=='string'||input.timeZone.length>100)invalid('Choose a due date and time zone');
  try{new Intl.DateTimeFormat('en-US',{timeZone:input.timeZone});}catch{invalid('Use a valid time zone');}
  p={dueDate,reason:text(input.reason,2000,true),timeZone:input.timeZone};id=uuid(id);
 }else if(action==='callback.offer'){
  if(!input||Object.keys(input).join(',')!=='recipientId')invalid('Choose one callback recipient');
  p={recipientId:uuid(input.recipientId)};id=uuid(id);
 }else if(action==='callback.accept'||action==='callback.cancel'){
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length)invalid('No handoff fields expected');
  p={};id=uuid(id);
 }else if(action==='contact.correct'){
  if(!input||Object.keys(input).sort().join(',')!=='activityId,note')invalid('Choose a logged contact and explain the correction');
  p={activityId:uuid(input.activityId),note:text(input.note,4000,true)};id=uuid(id);
 }else if(action==='contact'){
  if(!input||Object.keys(input).sort().join(',')!=='channel,note,outcome'||!['phone','text','email','in_person'].includes(input.channel)||!['attempted','connected'].includes(input.outcome))invalid('Choose a supported contact channel and outcome');
  p={channel:input.channel,outcome:input.outcome,note:text(input.note,4000)};id=uuid(id);
 }else if(action==='note'){
  if(!input||Object.keys(input).join(',')!=='note')invalid('Only note is permitted');p={note:text(input.note,4000,true)};uuid(id);
 }else{p=validate(input,action==='create');if(id)id=uuid(id);}
 const hash=createHash('sha256').update(JSON.stringify({action,id,revision,p:Object.fromEntries(Object.entries(p).sort(([a],[b])=>a.localeCompare(b)))})).digest('hex');
 for(let attempt=0;;attempt++)try{return await withScope(pool,ctx,async c=>{
  const receiptScope=[...scope(ctx),ctx.subject,key];
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(receiptScope)]);
  const prior=await c.query('SELECT * FROM roof_ops.lead_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND key=$4',receiptScope);
  if(prior.rowCount){
   if(prior.rows[0].lead_id){const lead=await fetchLead(c,ctx,prior.rows[0].lead_id);requireGrant(ctx,grant,lead.branchId);}
   if(prior.rows[0].request_hash!==hash)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'Key used for different input');
   return {result:prior.rows[0].response,replayed:true};
  }
  let before:Values|null=null,after:Values,note='',stage=action==='stage.configure';
  if(stage){
   const r=await c.query('SELECT * FROM roof_ops.lead_stage WHERE tenant_id=$1 AND entity_id=$2 AND code=$3 FOR UPDATE',[...scope(ctx),id]);before=r.rowCount?mapRow(r.rows[0]):null;
   if(!before)throw new ApiError('NOT_FOUND',404,'Stage not found');
   if(before.revision!==revision)throw new ApiError('REVISION_CONFLICT',409,'Stage changed; refresh and review');
   after=mapRow((await c.query('UPDATE roof_ops.lead_stage SET label=$4,position=$5,enabled=$6,revision=revision+1 WHERE tenant_id=$1 AND entity_id=$2 AND code=$3 RETURNING *',[...scope(ctx),id,p.label,p.position,p.enabled])).rows[0]);
  }else if(action==='create'){
   requireGrant(ctx,grant,p.branchId);await relationships(c,ctx,p,grant);
   await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify([...scope(ctx),p.branchId,p.customerId,p.propertyId])]);
   const duplicates=await candidates(c,ctx,p);
   if((duplicates.length&&!duplicates.some(d=>d.id===p.duplicateOfId))||(!duplicates.length&&p.duplicateOfId))throw new ApiError('DUPLICATE_REVIEW_REQUIRED',409,'Review current duplicate candidates before saving');
   note=p.duplicateOfId?'Reviewed duplicate: '+p.duplicateOfId:'';
   const keys=Object.keys(fields),values=[...scope(ctx),randomUUID(),p.branchId,p.customerId,p.propertyId,...keys.map(k=>p[k])];
   const r=await c.query(`INSERT INTO roof_ops.lead(tenant_id,entity_id,id,branch_id,customer_id,property_id,${keys.map(k=>fields[k]).join(',')}) VALUES(${values.map((_,i)=>'$'+(i+1)).join(',')}) RETURNING id`,values);
   after=await fetchLead(c,ctx,r.rows[0].id);
  }else{
   before=await fetchLead(c,ctx,id!,true);requireGrant(ctx,grant,before.branchId);
   if(before.revision!==revision)throw new ApiError('REVISION_CONFLICT',409,'Lead changed; refresh and review');
   if(action==='contact'&&['won','lost'].includes(before.stageCode))throw new ApiError('CLOSED_FOLLOWUP',422,'Reopen this lead before recording contact');
   if(action==='contact.correct'){
    const source=await c.query(`SELECT 1 FROM roof_ops.lead_activity a WHERE a.tenant_id=$1 AND a.entity_id=$2 AND a.lead_id=$3 AND a.id=$4
      AND a.contact_outcome IS NOT NULL AND NOT EXISTS(SELECT 1 FROM roof_ops.lead_activity x WHERE x.tenant_id=a.tenant_id AND x.entity_id=a.entity_id AND x.corrects_contact_id=a.id)`,[...scope(ctx),id,p.activityId]);
    if(!source.rowCount)throw new ApiError('CONTACT_CHANGED',409,'Select an active contact on this lead');
   }
   if(action==='callback.reschedule'){
    const localDay=new Intl.DateTimeFormat('en-CA',{timeZone:p.timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    if(before.pendingCallbackOwnerId||!before.nextAction||!before.dueDate||['won','lost'].includes(before.stageCode)||p.dueDate<=before.dueDate||p.dueDate<localDay)throw new ApiError('CALLBACK_DATE_CONFLICT',422,'Choose a later callback date on or after today and resolve any handoff first');
    await c.query('UPDATE roof_ops.lead SET due_date=$4,revision=revision+1,updated_at=clock_timestamp() WHERE tenant_id=$1 AND entity_id=$2 AND id=$3',[...scope(ctx),id,p.dueDate]);
    after=await fetchLead(c,ctx,id!);note=p.reason;
   }else if(action==='callback.offer'||action==='callback.accept'||action==='callback.cancel'){
    if(action==='callback.offer'&&(before.pendingCallbackOwnerId||p.recipientId===before.ownerId||!before.nextAction||['won','lost'].includes(before.stageCode)))throw new ApiError('CALLBACK_UNAVAILABLE',409,'Choose an open callback and a different owner');
    if(action!=='callback.offer'&&!before.pendingCallbackOwnerId)throw new ApiError('CALLBACK_CHANGED',409,'No callback handoff is pending');
    if(action==='callback.accept'&&ctx.subject!==before.pendingCallbackOwnerId)throw new ApiError('FORBIDDEN',403,'Only the assigned recipient may accept');
    const recipient=action==='callback.offer'?p.recipientId:before.pendingCallbackOwnerId;
    if(action!=='callback.cancel'){
      const member=await c.query("SELECT id FROM roof_ops.lock_processing_member($3) WHERE tenant_id=$1 AND entity_id=$2 AND $4=ANY(branch_ids) AND grants @> ARRAY['leads:read','leads:update']::text[]",[...scope(ctx),recipient,before.branchId]);
      if(!member.rowCount)throw new ApiError('INVALID_RECIPIENT',422,'An active lead editor in this branch is required');
    }
    await c.query('UPDATE roof_ops.lead SET pending_callback_owner_id=$4, owner_id=$5,revision=revision+1,updated_at=clock_timestamp() WHERE tenant_id=$1 AND entity_id=$2 AND id=$3',[...scope(ctx),id,action==='callback.offer'?recipient:null,action==='callback.accept'?recipient:before.ownerId]);
    after=await fetchLead(c,ctx,id!);
    note=action==='callback.offer'?'Callback handoff requested':action==='callback.accept'?'Callback handoff accepted':'Callback handoff canceled';
   }else if(action==='note'||action==='contact'||action==='contact.correct'){note=p.note;after=mapRow((await c.query(`UPDATE roof_ops.lead SET revision=revision+1,updated_at=clock_timestamp() WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 RETURNING *,to_char(due_date,'YYYY-MM-DD') AS due_date`,[...scope(ctx),id])).rows[0]);}
   else{
    if(['won','lost'].includes(before.stageCode)&&p.stageCode&&p.stageCode!==before.stageCode&&!p.reopen)throw new ApiError('REOPEN_REVIEW_REQUIRED',422,'Explicit review is required to change a closed disposition');
    if(p.reopen&&(!['won','lost'].includes(before.stageCode)||!p.stageCode||['won','lost'].includes(p.stageCode)))throw new ApiError('INVALID_REOPEN',422,'Choose an open stage when reopening');
    const merged={...before,...p};await relationships(c,ctx,merged,grant);
    if(before.pendingCallbackOwnerId&&(merged.nextAction!==before.nextAction||merged.dueDate!==before.dueDate||merged.ownerId!==before.ownerId||['won','lost'].includes(merged.stageCode)))throw new ApiError('CALLBACK_PENDING',409,'Resolve the pending callback handoff before changing its assignment or terms');
    const keys=Object.keys(p).filter(k=>k!=='reopen');if(!keys.length)invalid('Changes required');
    after=mapRow((await c.query(`UPDATE roof_ops.lead SET ${keys.map((k,i)=>fields[k]+'=$'+(i+4)).join(',')},revision=revision+1,updated_at=clock_timestamp() WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 RETURNING *,to_char(due_date,'YYYY-MM-DD') AS due_date`,[...scope(ctx),id,...keys.map(k=>p[k])])).rows[0]);
    if(p.reopen)note='Closed disposition reviewed and reopened';
   }
  }
  const activityId=await history(c,ctx,action.startsWith('callback.')?'update':action==='contact'||action==='contact.correct'?'note':action,before,after,note,stage,action==='contact'?{channel:p.channel,outcome:p.outcome}:undefined,action==='contact.correct'?p.activityId:undefined),result={record:after,activityId};
  await c.query('INSERT INTO roof_ops.lead_receipt(tenant_id,entity_id,subject,key,request_hash,lead_id,stage_code,response) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[...receiptScope,hash,stage?null:after.id,stage?after.code:null,result]);
  return {result,replayed:false};
 });}catch(e){if(attempt<2&&['40P01','40001'].includes((e as any).code))continue;throw safeDatabaseError(e);}
}
export async function scopedCrmManifest(c:PoolClient,ctx:RequestContext){
 requireGrant(ctx,'leads:export');requireGrant(ctx,'leads:read');
 return {
  stages:(await c.query('SELECT * FROM roof_ops.lead_stage ORDER BY code')).rows,
  leads:(await c.query('SELECT * FROM roof_ops.lead WHERE branch_id=ANY($1::uuid[]) ORDER BY id',[ctx.branchIds])).rows,
  activities:(await c.query('SELECT a.* FROM roof_ops.lead_activity a LEFT JOIN roof_ops.lead l ON l.id=a.lead_id AND l.tenant_id=a.tenant_id AND l.entity_id=a.entity_id WHERE a.lead_id IS NULL OR l.branch_id=ANY($1::uuid[]) ORDER BY a.id',[ctx.branchIds])).rows,
  receipts:(await c.query('SELECT r.* FROM roof_ops.lead_receipt r LEFT JOIN roof_ops.lead l ON l.id=r.lead_id AND l.tenant_id=r.tenant_id AND l.entity_id=r.entity_id WHERE r.lead_id IS NULL OR l.branch_id=ANY($1::uuid[]) ORDER BY r.subject,r.key',[ctx.branchIds])).rows,
 };
}
export async function crmManifest(pool:Pool,ctx:RequestContext){
 return withScope(pool,ctx,c=>scopedCrmManifest(c,ctx),true);
}

