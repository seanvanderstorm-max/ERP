import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {recordKind,recordDefinitions,validateCreate,validateUpdate,type RecordKind,type RecordRow} from '../domain/records.js';
type Values=Record<string,unknown>;
export function mapRow(row:Values):RecordRow{
  return Object.fromEntries(Object.entries(row).map(([k,v])=>[k.replace(/_([a-z])/g,(_,x:string)=>x.toUpperCase()),v instanceof Date?v.toISOString():v])) as RecordRow;
}
function scope(ctx:RequestContext){return [ctx.tenantId,ctx.entityId];}
function table(kind:RecordKind){return recordDefinitions[recordKind(kind)].table;}
function checkId(id:string){if(typeof id!=='string'||!uuidPattern.test(id))throw new ApiError('INVALID_REQUEST',400,'UUID required');}
async function fetchRecord(c:PoolClient,ctx:RequestContext,kind:RecordKind,id:string,lock=false):Promise<RecordRow>{
  checkId(id);
  const args:unknown[]=[...scope(ctx),id];
  const branch=kind==='jobs'?' AND branch_id=ANY($4::uuid[])':'';
  if(kind==='jobs')args.push(ctx.branchIds);
  const result=await c.query(`SELECT * FROM roof_ops.${table(kind)} WHERE tenant_id=$1 AND entity_id=$2 AND id=$3${branch}${lock?' FOR UPDATE':''}`,args);
  if(!result.rowCount)throw new ApiError('NOT_FOUND',404,'Record not found');
  return mapRow(result.rows[0]);
}
export async function getRecord(c:PoolClient,ctx:RequestContext,kind:RecordKind,id:string):Promise<RecordRow>{
  requireGrant(ctx,`${recordKind(kind)}:read`);return fetchRecord(c,ctx,kind,id);
}
export async function assertRecordVisible(c:PoolClient,ctx:RequestContext,kind:RecordKind,id:string):Promise<void>{
  await fetchRecord(c,ctx,recordKind(kind),id);
}
export async function listRecords(c:PoolClient,ctx:RequestContext,kind:RecordKind,query:{limit?:number;afterId?:string}):Promise<{records:RecordRow[];nextCursor:string|null}>{
  requireGrant(ctx,`${recordKind(kind)}:read`);
  const limit=query.limit??25;
  if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new ApiError('INVALID_REQUEST',400,'limit must be between 1 and 100');
  if(query.afterId)checkId(query.afterId);
  const args:unknown[]=[...scope(ctx)];
  let where='tenant_id=$1 AND entity_id=$2';
  if(query.afterId){args.push(query.afterId);where+=` AND id>$${args.length}::uuid`;}
  if(kind==='jobs'){args.push(ctx.branchIds);where+=` AND branch_id=ANY($${args.length}::uuid[])`;}
  args.push(limit+1);
  const result=await c.query(`SELECT * FROM roof_ops.${table(kind)} WHERE ${where} ORDER BY id LIMIT $${args.length}`,args);
  const records=result.rows.slice(0,limit).map(mapRow);
  return {records,nextCursor:result.rows.length>limit?records.at(-1)!.id:null};
}
async function relationships(c:PoolClient,ctx:RequestContext,kind:RecordKind,payload:Values){
  if(kind==='customers')return;
  const customer=await c.query('SELECT id FROM roof_ops.customer WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 AND disabled_at IS NULL FOR SHARE',[...scope(ctx),payload.customerId]);
  if(!customer.rowCount)throw new ApiError('INVALID_RELATIONSHIP',422,'Customer is unavailable');
  if(kind==='jobs'){
    requireGrant(ctx,'jobs:'+String(payload.__action??'create'),payload.branchId as string);
    const branch=await c.query('SELECT id FROM roof_ops.branch WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 AND disabled_at IS NULL',[...scope(ctx),payload.branchId]);
    const property=await c.query('SELECT id FROM roof_ops.property WHERE tenant_id=$1 AND entity_id=$2 AND id=$3 AND customer_id=$4 FOR SHARE',[...scope(ctx),payload.propertyId,payload.customerId]);
    if(!branch.rowCount||!property.rowCount)throw new ApiError('INVALID_RELATIONSHIP',422,'Job relationships are unavailable');
  }
}
export async function insertRecord(c:PoolClient,ctx:RequestContext,kind:RecordKind,input:Values):Promise<RecordRow>{
  kind=recordKind(kind);requireGrant(ctx,`${kind}:create`);
  const payload=validateCreate(kind,input);
  await relationships(c,ctx,kind,payload);
  const fields=recordDefinitions[kind].fields as Record<string,string>;
  const keys=Object.keys(payload),columns=keys.map(k=>fields[k]!);
  const values=[...scope(ctx),randomUUID(),...keys.map(k=>payload[k])];
  try{
    const result=await c.query(`INSERT INTO roof_ops.${table(kind)}(tenant_id,entity_id,id,${columns.join(',')}) VALUES(${values.map((_,i)=>`$${i+1}`).join(',')}) RETURNING *`,values);
    return mapRow(result.rows[0]);
  }catch(error){
    if(['40001','40P01'].includes((error as {code?:string}).code??''))throw error;
    throw safeDatabaseError(error);
  }
}
export async function updateRecord(c:PoolClient,ctx:RequestContext,kind:RecordKind,id:string,expectedRevision:number,input:Values):Promise<RecordRow>{
  kind=recordKind(kind);requireGrant(ctx,`${kind}:update`);
  if(!Number.isSafeInteger(expectedRevision)||expectedRevision<1)throw new ApiError('INVALID_REQUEST',400,'Positive revision required');
  const payload=validateUpdate(kind,input);
  const current=await fetchRecord(c,ctx,kind,id,true);
  if(current.revision!==expectedRevision)throw new ApiError('REVISION_CONFLICT',409,'Record changed; refresh and review');
  await relationships(c,ctx,kind,{...current,...payload,__action:'update'});
  const fields=recordDefinitions[kind].fields as Record<string,string>;
  const keys=Object.keys(payload),args=[...keys.map(k=>payload[k]),...scope(ctx),id,expectedRevision];
  const n=keys.length;
  try{
    const result=await c.query(`UPDATE roof_ops.${table(kind)} SET ${keys.map((k,i)=>`${fields[k]}=$${i+1}`).join(',')},revision=revision+1,updated_at=clock_timestamp() WHERE tenant_id=$${n+1} AND entity_id=$${n+2} AND id=$${n+3} AND revision=$${n+4} RETURNING *`,args);
    if(!result.rowCount)throw new ApiError('REVISION_CONFLICT',409,'Record changed; refresh and review');
    return mapRow(result.rows[0]);
  }catch(error){
    if(['40001','40P01'].includes((error as {code?:string}).code??''))throw error;
    throw safeDatabaseError(error);
  }
}
