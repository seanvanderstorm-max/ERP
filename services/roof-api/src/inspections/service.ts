import {createHash,randomUUID} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {mapRow} from '../records/repository.js';
type Values=Record<string,any>;
const scope=(ctx:RequestContext)=>[ctx.tenantId,ctx.entityId];
const invalid=(s:string):never=>{throw new ApiError('INVALID_REQUEST',400,s);};
function object(v:unknown):asserts v is Values{if(!v||typeof v!=='object'||Array.isArray(v))invalid('Object required');}
function exact(v:Values,keys:string[],required=keys){object(v);if(Object.keys(v).some(k=>!keys.includes(k))||required.some(k=>!(k in v)))invalid('Invalid or missing fields');}
function text(v:unknown,n:number,required=false){if(typeof v!=='string'||v.length>n||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)||required&&!v.trim())invalid('Invalid or missing text');return (v as string).trim();}
function uuid(v:unknown){if(typeof v!=='string'||!uuidPattern.test(v))invalid('UUID required');return String(v).toLowerCase();}
function date(v:unknown){if(v===null)return null;if(typeof v!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)invalid('Valid date between 2000 and 2099 required');return v;}
function instant(v:unknown){if(typeof v!=='string'||!/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)||!Number.isFinite(Date.parse(v)))invalid('Explicit scheduled instant with timezone offset required');date(String(v).slice(0,10));return new Date(String(v)).toISOString();}
function zone(v:unknown){const s=text(v,100,true);try{new Intl.DateTimeFormat('en-US',{timeZone:s}).format();}catch{invalid('Valid IANA timezone required');}return s;}
export const defaultChecklistItems=[{key:'covering',label:'Roof covering',required:true},{key:'condition',label:'Visible condition',required:true},{key:'drainage',label:'Drainage and penetrations',required:false},{key:'access',label:'Site access',required:true}];
export async function seedInspectionChecklist(c:PoolClient,tenant:string,entity:string){await c.query("INSERT INTO roof_ops.inspection_checklist(tenant_id,entity_id,label,items) VALUES($1,$2,'Roof and site observations',$3) ON CONFLICT DO NOTHING",[tenant,entity,JSON.stringify(defaultChecklistItems)]);}
export const emptyFindings=()=>({roofCovering:'unknown',condition:'unknown',observations:'',customerStatements:'',accessNotes:'',measurementNotes:'',measurements:[]});
function findings(v:Values){
 exact(v,Object.keys(emptyFindings()));
 if(!['unknown','asphalt_shingle','metal','tile','low_slope','other'].includes(v.roofCovering)||!['unknown','not_observed','good','fair','poor'].includes(v.condition))invalid('Invalid observed roof condition');
 if(!Array.isArray(v.measurements)||v.measurements.length>30)invalid('At most 30 measurements permitted');
 return {...Object.fromEntries(['observations','customerStatements','accessNotes','measurementNotes'].map(k=>[k,text(v[k],4000)])),roofCovering:v.roofCovering,condition:v.condition,measurements:v.measurements.map((m:Values)=>{
  exact(m,['label','value','unit','basis','method']);if(typeof m.value!=='number'||!Number.isFinite(m.value)||m.value<=0||m.value>1e9||!['ft','sq_ft','squares','in','count'].includes(m.unit)||m.unit==='count'&&!Number.isInteger(m.value)||!['estimated','verified'].includes(m.basis))invalid('Invalid measurement value, unit or basis');
  return {label:text(m.label,100,true),value:m.value,unit:m.unit,basis:m.basis,method:text(m.method,1000,m.basis==='verified')};
 })};
}
function checklistItems(v:unknown){if(!Array.isArray(v)||v.length<1||v.length>20)invalid('Choose 1 to 20 checklist items');const seen=new Set();return (v as Values[]).map(i=>{exact(i,['key','label','required']);if(typeof i.key!=='string'||!/^[a-z][a-z0-9_]{0,39}$/.test(i.key)||seen.has(i.key)||typeof i.required!=='boolean')invalid('Unique checklist keys and required flags are needed');seen.add(i.key);return {key:i.key,label:text(i.label,150,true),required:i.required};});}
function answers(v:Values,snapshot:Values){exact(v,snapshot.items.map((i:Values)=>i.key));return Object.fromEntries(snapshot.items.map((i:Values)=>{const a=v[i.key];exact(a,['state','note']);if(!['unknown','observed','not_observed','not_applicable'].includes(a.state))invalid('Invalid checklist answer');return [i.key,{state:a.state,note:text(a.note,2000)}];}));}
const editableColumns:Record<string,string>={title:'title',inspectorId:'inspector_id',scheduledAt:'scheduled_at',timeZone:'time_zone',observedDate:'observed_date',state:'state',findings:'findings',answers:'answers',internalNotes:'internal_notes'};
function normalize(input:Values,create=false){object(input);const allowed=create?['leadId','inspectorId','title','scheduledAt','timeZone']:Object.keys(editableColumns);exact(input,allowed,create?allowed:[]);if(!Object.keys(input).length)invalid('Changes required');const p:Values={};for(const[k,v]of Object.entries(input)){
 if(['leadId','inspectorId'].includes(k))p[k]=uuid(v);else if(k==='scheduledAt')p[k]=instant(v);else if(k==='timeZone')p[k]=zone(v);else if(k==='observedDate')p[k]=date(v);else if(k==='findings')p[k]=findings(v);else if(k==='answers'){object(v);p[k]=v;}else if(k==='state'){if(!['scheduled','in_progress'].includes(String(v)))invalid('Use an explicit review, cancel or reopen command');p[k]=v;}else p[k]=text(v,k==='title'?200:4000,k==='title');
 }return p;}
async function fetchInspection(c:PoolClient,ctx:RequestContext,id:string,lock=false):Promise<Values>{
 const row=(await c.query(`SELECT i.*,to_char(i.observed_date,'YYYY-MM-DD') AS observed_date FROM roof_ops.inspection i JOIN roof_ops.branch b ON b.tenant_id=i.tenant_id AND b.entity_id=i.entity_id AND b.id=i.branch_id WHERE i.tenant_id=$1 AND i.entity_id=$2 AND i.id=$3 AND i.branch_id=ANY($4::uuid[]) AND b.disabled_at IS NULL${lock?' FOR UPDATE OF i':''}`,[...scope(ctx),uuid(id),ctx.branchIds])).rows[0];if(!row)throw new ApiError('NOT_FOUND',404,'Inspection not found');return mapRow(row);
}
async function inspector(c:PoolClient,ctx:RequestContext,id:string,branch:string){const r=await c.query("SELECT id FROM roof_ops.identity_member WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 AND $4=ANY(branch_ids) AND disabled_at IS NULL AND grants @> ARRAY['inspections:read','inspections:update']::text[]",[...scope(ctx),id,branch]);if(!r.rowCount)throw new ApiError('INVALID_INSPECTOR',422,'Choose an active inspector permitted in this branch');}
async function template(c:PoolClient,lock=false):Promise<Values>{const r=await c.query('SELECT * FROM roof_ops.inspection_checklist WHERE code=\'roof_site\''+(lock?' FOR UPDATE':''));if(!r.rowCount)throw new ApiError('CHECKLIST_UNAVAILABLE',422,'Inspection checklist must be initialized');return mapRow(r.rows[0]);}
export async function inspectionRead(pool:Pool,ctx:RequestContext,kind:'list'|'get'|'history'|'inspectors'|'checklist',query:Values={}){
 requireGrant(ctx,'inspections:read');return withScope(pool,ctx,async c=>{
  if(kind==='checklist')return template(c);
  if(kind==='inspectors')return {records:(await c.query("SELECT id,provider_subject AS label,branch_ids FROM roof_ops.identity_member WHERE tenant_id=$1 AND entity_id=$2 AND disabled_at IS NULL AND branch_ids && $3::uuid[] AND grants @> ARRAY['inspections:read','inspections:update']::text[] ORDER BY id",[...scope(ctx),ctx.branchIds])).rows.map(r=>({id:r.id,label:r.label,branchIds:r.branch_ids.filter((b:string)=>ctx.branchIds.includes(b))}))};
  if(kind==='get')return fetchInspection(c,ctx,query.id);
  const limit=Number(query.limit??100);if(!Number.isSafeInteger(limit)||limit<1||limit>100)invalid('Limit must be 1 to 100');
  if(kind==='history'){
   await fetchInspection(c,ctx,query.id);const after=Number(query.afterRevision??0);if(!Number.isSafeInteger(after)||after<0)invalid('Invalid history cursor');
   const rows=(await c.query("SELECT * FROM roof_ops.inspection_history WHERE inspection_id=$1 AND (after_snapshot->>'revision')::integer>$2 ORDER BY (after_snapshot->>'revision')::integer LIMIT $3",[query.id,after,limit+1])).rows;
   const records=rows.slice(0,limit).map(mapRow);return {records,nextRevision:rows.length>limit?(records.at(-1)!.afterSnapshot as Values).revision:null};
  }
  if(query.afterId)uuid(query.afterId);
  const rows=(await c.query(`SELECT i.*,to_char(i.observed_date,'YYYY-MM-DD') AS observed_date FROM roof_ops.inspection i JOIN roof_ops.branch b ON b.tenant_id=i.tenant_id AND b.entity_id=i.entity_id AND b.id=i.branch_id WHERE i.branch_id=ANY($1::uuid[]) AND b.disabled_at IS NULL AND ($2::uuid IS NULL OR i.id>$2) ORDER BY i.id LIMIT $3`,[ctx.branchIds,query.afterId??null,limit+1])).rows;
  const records=rows.slice(0,limit).map(mapRow);return {records,nextCursor:rows.length>limit?records.at(-1)!.id:null};
 });
}
export async function inspectionCommand(pool:Pool,ctx:RequestContext,action:'create'|'update'|'complete'|'cancel'|'reopen'|'checklist.configure',input:Values,key:string,id?:string,revision?:number){
 const grant=action==='create'?'inspections:create':action==='checklist.configure'?'inspections:configure':action==='complete'?'inspections:review':'inspections:update';requireGrant(ctx,grant);requireGrant(ctx,'inspections:read');
 if(typeof key!=='string'||!key.trim()||key.trim()!==key||key.length>200||/[\x00-\x1f\x7f]/.test(key))invalid('Valid Idempotency-Key required');
 if(action!=='create'&&(!Number.isSafeInteger(revision)||(revision??0)<1))invalid('Positive If-Match revision required');
 let p:Values;
 if(action==='create'||action==='update')p=normalize(input,action==='create');
 else if(action==='complete'){exact(input,['reviewOutcome','reviewNotes']);if(!['ready_for_estimate','needs_followup','unable_to_inspect'].includes(input.reviewOutcome))invalid('Explicit review outcome required');p={reviewOutcome:input.reviewOutcome,reviewNotes:text(input.reviewNotes,4000,true)};}
 else if(action==='checklist.configure'){exact(input,['label','items']);p={label:text(input.label,100,true),items:checklistItems(input.items)};}
 else{exact(input,['reason']);p={reason:text(input.reason,4000,true)};}
 if(action!=='create'&&action!=='checklist.configure')id=uuid(id);
 const stable=(v:any):any=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
 const hash=createHash('sha256').update(JSON.stringify(stable({action,id:id??null,revision:revision??null,p}))).digest('hex');
 for(let attempt=0;;attempt++)try{return await withScope(pool,ctx,async c=>{
  const identity=[...scope(ctx),ctx.subject,key];await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['inspection',...identity])]);
  const receipt=(await c.query('SELECT * FROM roof_ops.inspection_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND key=$4',identity)).rows[0];
  if(receipt){if(receipt.inspection_id){const r=await fetchInspection(c,ctx,receipt.inspection_id);requireGrant(ctx,grant,r.branchId);}if(receipt.request_hash!==hash)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'Key used for different input');return {result:receipt.response,replayed:true};}
  let before:Values|null=null,after:Values;
  if(action==='checklist.configure'){
   before=await template(c,true);if(before.revision!==revision)throw new ApiError('REVISION_CONFLICT',409,'Checklist changed; refresh and review');
   after=mapRow((await c.query("UPDATE roof_ops.inspection_checklist SET label=$1,items=$2,revision=revision+1 WHERE code='roof_site' RETURNING *",[p.label,JSON.stringify(p.items)])).rows[0]);
  }else if(action==='create'){
   requireGrant(ctx,'leads:read');
   const lead=(await c.query(`SELECT l.* FROM roof_ops.lead l JOIN roof_ops.branch b ON b.tenant_id=l.tenant_id AND b.entity_id=l.entity_id AND b.id=l.branch_id JOIN roof_ops.customer u ON u.tenant_id=l.tenant_id AND u.entity_id=l.entity_id AND u.id=l.customer_id WHERE l.tenant_id=$1 AND l.entity_id=$2 AND l.id=$3 AND l.branch_id=ANY($4::uuid[]) AND b.disabled_at IS NULL AND u.disabled_at IS NULL FOR SHARE OF l,u`,[...scope(ctx),p.leadId,ctx.branchIds])).rows[0];
   if(!lead)throw new ApiError('NOT_FOUND',404,'Qualified lead not found');if(lead.stage_code!=='qualified')throw new ApiError('LEAD_NOT_QUALIFIED',422,'Qualify the lead before scheduling an inspection');requireGrant(ctx,grant,lead.branch_id);
   await inspector(c,ctx,p.inspectorId,lead.branch_id);const checklist=await template(c);const initialAnswers=Object.fromEntries(checklist.items.map((i:Values)=>[i.key,{state:'unknown',note:''}]));
   const created=(await c.query(`INSERT INTO roof_ops.inspection(tenant_id,entity_id,id,lead_id,branch_id,customer_id,property_id,inspector_id,title,scheduled_at,time_zone,checklist_snapshot,answers,findings) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,[...scope(ctx),randomUUID(),lead.id,lead.branch_id,lead.customer_id,lead.property_id,p.inspectorId,p.title,p.scheduledAt,p.timeZone,JSON.stringify(checklist),JSON.stringify(initialAnswers),JSON.stringify(emptyFindings())])).rows[0];
   after=await fetchInspection(c,ctx,created.id);
  }else{
   before=await fetchInspection(c,ctx,id!,true);requireGrant(ctx,grant,before.branchId);if(before.revision!==revision)throw new ApiError('REVISION_CONFLICT',409,'Inspection changed; refresh and review');
   const closed=['completed','cancelled'].includes(before.state);let change:Values={};
   if(action==='reopen'){if(!closed)throw new ApiError('INVALID_STATE',409,'Only a closed inspection can be reopened');change={state:'in_progress',review_outcome:null,review_notes:'',media:[]};}
   else{
    if(closed)throw new ApiError('INSPECTION_CLOSED',409,'Reopen this inspection with a reason before changing evidence');
    if(action==='cancel')change={state:'cancelled'};
    if(action==='update'){
     if(p.inspectorId)await inspector(c,ctx,p.inspectorId,before.branchId);
     if(p.answers)p.answers=answers(p.answers,before.checklistSnapshot);
     change=Object.fromEntries(Object.entries(p).map(([k,v])=>[editableColumns[k]!,v]));
    }
    if(action==='complete'){
     const f=before.findings,a=before.answers;
     if(!before.observedDate||!f.observations.trim()||before.checklistSnapshot.items.some((i:Values)=>i.required&&(!a[i.key]||a[i.key].state==='unknown'||['not_observed','not_applicable'].includes(a[i.key].state)&&!a[i.key].note.trim())))throw new ApiError('INCOMPLETE_INSPECTION',422,'Observed date, findings and resolved required checklist items are needed');
     if(p.reviewOutcome==='ready_for_estimate'&&(f.roofCovering==='unknown'||['unknown','not_observed'].includes(f.condition)))throw new ApiError('INCOMPLETE_INSPECTION',422,'Observe roof covering and condition before marking ready for estimating');
     const media=(await c.query(`SELECT d.id AS document_id,d.revision,v.id AS version_id,v.number,v.filename,v.sha256,v.scan_state FROM roof_ops.document d JOIN roof_ops.document_version v ON v.document_id=d.id AND v.tenant_id=d.tenant_id AND v.entity_id=d.entity_id WHERE d.inspection_id=$1 AND d.retired_at IS NULL ORDER BY d.id,v.number`,[id])).rows.map(mapRow);
     change={state:'completed',review_outcome:p.reviewOutcome,review_notes:p.reviewNotes,media};
    }
   }
   const entries=Object.entries(change),values=entries.map(([,v])=>v!==null&&typeof v==='object'?JSON.stringify(v):v);
   after=mapRow((await c.query(`UPDATE roof_ops.inspection SET ${entries.map(([k],i)=>k+'=$'+(i+4)).join(',')},revision=revision+1,updated_at=clock_timestamp() WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 RETURNING *,to_char(observed_date,'YYYY-MM-DD') AS observed_date`,[...scope(ctx),id,...values])).rows[0]);
  }
  const eventId=randomUUID(),config=action==='checklist.configure';await c.query(`INSERT INTO roof_ops.inspection_history(tenant_id,entity_id,id,inspection_id,checklist_code,action,reason,actor,request_id,before_snapshot,after_snapshot) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,[...scope(ctx),eventId,config?null:after.id,config?'roof_site':null,action,p.reason??'',ctx.subject,ctx.requestId,before,after]);
  const result={record:after,eventId};await c.query('INSERT INTO roof_ops.inspection_receipt(tenant_id,entity_id,subject,key,request_hash,inspection_id,checklist_code,response) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[...identity,hash,config?null:after.id,config?'roof_site':null,result]);return {result,replayed:false};
 });}catch(e){if(attempt<2&&['40P01','40001'].includes((e as any).code))continue;throw safeDatabaseError(e);}
}
export async function scopedInspectionManifest(c:PoolClient,ctx:RequestContext){
 requireGrant(ctx,'inspections:read');requireGrant(ctx,'inspections:export');
 return {checklists:(await c.query('SELECT * FROM roof_ops.inspection_checklist ORDER BY code')).rows,inspections:(await c.query('SELECT * FROM roof_ops.inspection WHERE branch_id=ANY($1::uuid[]) ORDER BY id',[ctx.branchIds])).rows,history:(await c.query('SELECT h.* FROM roof_ops.inspection_history h LEFT JOIN roof_ops.inspection i ON i.tenant_id=h.tenant_id AND i.entity_id=h.entity_id AND i.id=h.inspection_id WHERE h.inspection_id IS NULL OR i.branch_id=ANY($1::uuid[]) ORDER BY h.id',[ctx.branchIds])).rows,receipts:(await c.query('SELECT r.* FROM roof_ops.inspection_receipt r LEFT JOIN roof_ops.inspection i ON i.tenant_id=r.tenant_id AND i.entity_id=r.entity_id AND i.id=r.inspection_id WHERE r.inspection_id IS NULL OR i.branch_id=ANY($1::uuid[]) ORDER BY r.subject,r.key',[ctx.branchIds])).rows};
}
export async function inspectionManifest(pool:Pool,ctx:RequestContext){return withScope(pool,ctx,c=>scopedInspectionManifest(c,ctx),true);}
