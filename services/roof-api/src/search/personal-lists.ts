import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {workspaceSearch} from './service.js';
import {commercialKinds} from './commercial-search.js';
import {exact} from '../estimates/calculation.js';
import {stableJSON} from '../estimates/service.js';
type V=Record<string,any>;
const route='/v1/me/business-lists',table='roof_ops.personal_business_list',columns='id,name,criteria,revision';
const fail=(code:string,status:number,msg:string):never=>{throw new ApiError(code,status,msg);};
function key(v:unknown){if(typeof v!=='string'||!uuidPattern.test(v))return fail('INVALID_REQUEST',400,'Invalid personal list identifier.');return v.toLowerCase();}
function wording(v:unknown,min:number,max:number){if(typeof v!=='string'||v.trim().length<min||v.trim().length>max||/[\x00-\x1f\x7f]/.test(v))return fail('INVALID_REQUEST',400,'Enter valid list wording.');return v.trim();}
function permitted(ctx:RequestContext,kind:string){const g=Object.hasOwn(commercialKinds,kind)?commercialKinds[kind]!.grants:['jobs','customers','properties'].includes(kind)?[kind+':read']:[];return g.length>0&&g.every(s=>ctx.grants.includes(s));}
async function owned<T>(pool:Pool,ctx:RequestContext,fn:(c:PoolClient,now:RequestContext)=>Promise<T>){
 return withScope(pool,ctx,async c=>{
  const {rows:[member]}=await c.query("SELECT m.*,set_config('app.personal_list_member',m.id::text,true) FROM roof_ops.lock_processing_member($1) m WHERE tenant_id=$2 AND entity_id=$3",[key(ctx.subject),ctx.tenantId,ctx.entityId]);
  if(!member)throw new ApiError('FORBIDDEN',403,'Active personal workspace membership required.');
  const current=await c.query('SELECT id FROM roof_ops.branch WHERE disabled_at IS NULL AND id=ANY($1::uuid[])',[ctx.branchIds.filter(b=>member.branch_ids.includes(b))]);
  return fn(c,{...ctx,grants:ctx.grants.filter(g=>member.grants.includes(g)),branchIds:current.rows.map(r=>String(r.id))});
 });
}
function criteria(v:V,ctx:RequestContext){
 const query=wording(v.query,2,100),kind=wording(v.kind,1,50),branch=v.branch===null?null:key(v.branch);
 if(!permitted(ctx,kind)||branch&&!ctx.branchIds.includes(branch))return fail('FORBIDDEN',403,'Choose a currently accessible category and branch.');
 if(branch&&['properties','customers'].includes(kind))return fail('INVALID_REQUEST',400,'This category uses the company directory.');
 return {query,kind,branch};
}
function visibleList(row:V,now:RequestContext){
 const f=row.criteria;
 if(!permitted(now,f.kind)||f.branch&&!now.branchIds.includes(f.branch))return {id:row.id,name:row.name,revision:row.revision,criteria:{query:'',kind:null,branch:null},needsReview:true};
 return {...row,needsReview:false};
}
function conflict(){return new ApiError('PERSONAL_LIST_CHANGED',409,'The saved list or its name changed. Refresh the register.');}
export function registerBusinessLists(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
 const opts={preHandler:guard};
 app.get(route,opts,async(r,reply)=>{
  const q=r.query as V;exact(q,['after'],[]);const after=q.after===undefined?null:key(q.after);
  const result=await owned(pool,context(r),async(c,now)=>{
   const rows=(await c.query('SELECT '+columns+' FROM '+table+' WHERE removed_at IS NULL AND ($1::uuid IS NULL OR id>$1) ORDER BY id LIMIT 26',[after])).rows;
   return {items:rows.slice(0,25).map(row=>visibleList(row,now)),next:rows.length>25?rows[24]!.id:null};
  });return reply.header('Cache-Control','private, no-store').send(result);
 });
 app.post(route+'/:id/results',opts,async(r,reply)=>{
  const id=key((r.params as V).id),v=r.body as V;exact(v,['revision','after'],['revision']);
  if(!Number.isSafeInteger(v.revision)||v.revision<1)return fail('INVALID_REQUEST',400,'Select a saved list revision.');
  const after=v.after===undefined?undefined:key(v.after),result=await owned(pool,context(r),async(c,now)=>{
   const row=(await c.query('SELECT '+columns+' FROM '+table+' WHERE id=$1 AND removed_at IS NULL',[id])).rows[0];if(!row)return fail('NOT_FOUND',404,'Personal list unavailable.');
   if(row.revision!==v.revision)throw conflict();return {row,filters:criteria(row.criteria,now),now};
  });
  const page=await workspaceSearch(pool,result.now,{...result.filters,limit:25,cursor:after});return reply.header('Cache-Control','private, no-store').send({id,revision:v.revision,kind:result.filters.kind,...page});
 });
 app.get(route+'/:id',opts,async(r,reply)=>{
  const id=key((r.params as V).id);const item=await owned(pool,context(r),async(c,now)=>{const row=(await c.query('SELECT '+columns+' FROM '+table+' WHERE id=$1 AND removed_at IS NULL',[id])).rows[0];return row&&visibleList(row,now);});
  if(!item)return fail('NOT_FOUND',404,'Personal list unavailable.');return reply.header('Cache-Control','private, no-store').send(item);
 });
 app.patch(route+'/:id',opts,async(r,reply)=>{
  const id=key((r.params as V).id),v=r.body as V;exact(v,['revision','name','criteria'],['revision','name']);
  if(!Number.isSafeInteger(v.revision)||v.revision<1)return fail('INVALID_REQUEST',400,'Choose the saved revision.');
  const name=wording(v.name,1,120);
  const row=await owned(pool,context(r),async(c,now)=>{
   const old=(await c.query('SELECT '+columns+' FROM '+table+' WHERE id=$1 AND removed_at IS NULL FOR UPDATE',[id])).rows[0];
   if(!old)return fail('NOT_FOUND',404,'Personal list unavailable.');
   if(!v.criteria&&visibleList(old,now).needsReview)return fail('FORBIDDEN',403,'Choose new accessible filters for this saved list.');
   if(v.criteria)exact(v.criteria,['query','kind','branch']);const filters=v.criteria?criteria(v.criteria,now):old.criteria;
   const same=old.name===name&&stableJSON(filters)===stableJSON(old.criteria);
   if(old.revision!==v.revision){if(old.revision===v.revision+1&&same)return old;throw conflict();}
   if(same)return old;
   try{return (await c.query('UPDATE '+table+' SET name=$2,criteria=$3::jsonb,revision=revision+1 WHERE id=$1 RETURNING '+columns,[id,name,JSON.stringify(filters)])).rows[0];}
   catch(e){if((e as {code?:string}).code==='23505')throw conflict();throw e;}
  });return reply.send(row);
 });
 app.delete(route+'/:id',opts,async(r,reply)=>{
  const id=key((r.params as V).id),v=r.body as V;exact(v,['revision']);if(!Number.isSafeInteger(v.revision)||v.revision<1)return fail('INVALID_REQUEST',400,'Select a current revision.');
  const removed=await owned(pool,context(r),async c=>{
   const row=(await c.query('SELECT id,revision,removed_at FROM '+table+' WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!row)return fail('NOT_FOUND',404,'Personal list unavailable.');
   if(row.removed_at&&row.revision===v.revision+1)return {id,removed:true};if(row.removed_at||row.revision!==v.revision)throw conflict();
   await c.query('UPDATE '+table+' SET removed_at=clock_timestamp(),revision=revision+1 WHERE id=$1',[id]);return {id,removed:true};
  });return reply.send(removed);
 });
 app.post(route,opts,async(r,reply)=>{
  const v=r.body as V;exact(v,['id','name','query','kind','branch']);const id=key(v.id),name=wording(v.name,1,120);
  const result=await owned(pool,context(r),async(c,ctx)=>{
   const filters=criteria(v,ctx),args=[ctx.tenantId,ctx.entityId,ctx.subject,id,name,JSON.stringify(filters)];
   const ins=await c.query('INSERT INTO '+table+'(tenant_id,entity_id,member_id,id,name,criteria,revision) VALUES($1,$2,$3,$4,$5,$6::jsonb,1) ON CONFLICT DO NOTHING RETURNING '+columns,args);
   if(ins.rows.length)return {record:ins.rows[0],created:true};
   const row=(await c.query('SELECT '+columns+' FROM '+table+' WHERE id=$1 AND removed_at IS NULL',[id])).rows[0];if(!row||row.name!==name||stableJSON(row.criteria)!==stableJSON(filters))throw conflict();
   return {record:row,created:false};
  });return reply.code(result.created?201:200).send(result.record);
 });
}