import type {Pool} from 'pg';
import {assertContext,requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';

const invalid=():never=>{throw new ApiError('INVALID_REQUEST',400,'Invalid relationship review');};
const isUuid=(x:unknown):x is string=>typeof x==='string'&&uuidPattern.test(x);
type References={customerId:string;branchId?:string;propertyId?:string};

/** Read-only advisory check. It neither reserves relationships nor authorizes a future import. */
export async function reviewBulkRelationships(pool:Pool,ctx:RequestContext,input:unknown){
 assertContext(ctx);
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join(',')!=='kind,rows')return invalid();
 const p=input as Record<string,unknown>,kind=p.kind;
 if(kind!=='properties'&&kind!=='jobs'||!Array.isArray(p.rows)||p.rows.length<1||p.rows.length>500)return invalid();
 const rows:References[]=p.rows.map(value=>{
  if(!value||typeof value!=='object'||Array.isArray(value))return invalid();
  const r=value as Record<string,unknown>;
  if(Object.keys(r).sort().join(',')!==(kind==='properties'?'customerId':'branchId,customerId,propertyId')||!isUuid(r.customerId)||kind==='jobs'&&(!isUuid(r.branchId)||!isUuid(r.propertyId)))return invalid();
  return kind==='properties'?{customerId:r.customerId as string}:{customerId:r.customerId as string,branchId:r.branchId as string,propertyId:r.propertyId as string};
 });
 for(const grant of kind==='properties'?['customers:read','properties:read','properties:create']:['customers:read','properties:read','jobs:read','jobs:create'])requireGrant(ctx,grant);
 if(!uuidPattern.test(ctx.subject))throw new ApiError('FORBIDDEN',403,'Current membership required');
 try{return await withScope(pool,ctx,async c=>{
  await c.query("SET LOCAL statement_timeout = '5s'");
  const member=(await c.query('SELECT * FROM roof_ops.lock_processing_member($1) WHERE tenant_id=$2 AND entity_id=$3',[ctx.subject,ctx.tenantId,ctx.entityId])).rows[0];
  const same=(a:readonly string[],b:readonly string[])=>JSON.stringify([...new Set(a)].sort())===JSON.stringify([...new Set(b)].sort());
  if(!member||!Array.isArray(member.grants)||!Array.isArray(member.branch_ids)||!same(ctx.grants,member.grants))throw new ApiError('FORBIDDEN',403,'Current membership changed');
  const assigned=new Set((member.branch_ids as string[]).map(x=>x.toLowerCase())),active=[...new Set(ctx.branchIds.map(x=>x.toLowerCase()).filter(x=>assigned.has(x)))].sort();
  if(!active.length||!same(active,ctx.branchIds.map(x=>x.toLowerCase())))throw new ApiError('FORBIDDEN',403,'Current branch access required');
  for(const branch of active)if(!(await c.query('SELECT id FROM roof_ops.lock_billing_branch($1)',[branch])).rowCount)throw new ApiError('FORBIDDEN',403,'Current branch access required');
  const current=(await c.query('SELECT id FROM roof_ops.branch WHERE id=ANY($1::uuid[]) AND disabled_at IS NULL',[[...assigned]])).rows.map(r=>String(r.id).toLowerCase());
  if(!same(active,current))throw new ApiError('FORBIDDEN',403,'Current branch access changed');
  const args:unknown[]=[ctx.tenantId,ctx.entityId,rows.map(r=>r.customerId)];
  const sql=kind==='properties'?`SELECT customer.id FROM roof_ops.customer customer WHERE customer.tenant_id=$1 AND customer.entity_id=$2 AND customer.id=ANY($3::uuid[]) AND customer.disabled_at IS NULL`:
   `SELECT property.id,property.customer_id FROM roof_ops.property property JOIN roof_ops.customer customer ON customer.tenant_id=property.tenant_id AND customer.entity_id=property.entity_id AND customer.id=property.customer_id WHERE property.tenant_id=$1 AND property.entity_id=$2 AND property.id=ANY($4::uuid[]) AND customer.id=ANY($3::uuid[]) AND customer.disabled_at IS NULL`;
  if(kind==='jobs')args.push(rows.map(r=>r.propertyId));
  const visible=await c.query(sql,args);
  const keys=new Set(visible.rows.map(r=>kind==='properties'?String(r.id).toLowerCase():`${String(r.id).toLowerCase()}:${String(r.customer_id).toLowerCase()}`));
  const results=rows.map((r,index)=>({index,status:(kind==='properties'?keys.has(r.customerId.toLowerCase()):active.includes(r.branchId!.toLowerCase())&&keys.has(`${r.propertyId!.toLowerCase()}:${r.customerId.toLowerCase()}`))?'ready':'unavailable'}));
  return {kind,scope:{subject:ctx.subject,tenantId:ctx.tenantId,entityId:ctx.entityId,branchIds:ctx.branchIds,grants:ctx.grants},results};
 },'repeatable-read');}catch(error){throw safeDatabaseError(error);}
}
