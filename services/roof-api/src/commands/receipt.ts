import {createHash,randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {ApiError,safeDatabaseError} from '../domain/errors.js';
import {recordKind,validateCreate,type CreateRequest,type UpdateRequest,type RecordRow} from '../domain/records.js';
import {withScope} from '../db/scope.js';
import {insertRecord,updateRecord,assertRecordVisible} from '../records/repository.js';
import {appendAudit} from '../audit/append.js';
export type CommandResult={record:RecordRow;commandId:string;auditEventId:string};
export type CommandOutcome={result:CommandResult;replayed:boolean};
export type CommandOptions={audit?:typeof appendAudit};
async function retryTransaction<T>(work:()=>Promise<T>):Promise<T>{
  for(let attempt=0;;attempt++){
    try{return await work();}
    catch(error){
      const code=(error as {code?:string}).code;
      if(attempt<2&&(code==='40001'||code==='40P01'))continue;
      throw safeDatabaseError(error);
    }
  }
}
export async function createRecord(pool:Pool,ctx:RequestContext,request:CreateRequest,options:CommandOptions={}):Promise<CommandOutcome>{
  const kind=recordKind(request.kind);
  requireGrant(ctx,`${kind}:create`);
  const payload=validateCreate(kind,request.payload);
  if(kind==='jobs')requireGrant(ctx,'jobs:create',payload.branchId as string);
  if(typeof request.key!=='string'||request.key.length<1||request.key.length>200||request.key.trim()!==request.key||/[\x00-\x1f\x7f]/.test(request.key))throw new ApiError('INVALID_REQUEST',400,'Valid Idempotency-Key required');
  const normalized=Object.fromEntries(Object.entries(payload).sort(([a],[b])=>a.localeCompare(b)));
  const identity=[ctx.tenantId.toLowerCase(),ctx.entityId.toLowerCase(),ctx.subject,kind,request.key];
  const hash=createHash('sha256').update(JSON.stringify({scope:identity.slice(0,4),payload:normalized})).digest('hex');
  return retryTransaction(()=>withScope(pool,ctx,async c=>{
    await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(identity)]);
    const receipt=await c.query('SELECT request_hash,response FROM roof_ops.command_receipt WHERE tenant_id=$1 AND entity_id=$2 AND subject=$3 AND kind=$4 AND key=$5',identity);
    if(receipt.rowCount){
      if(receipt.rows[0].request_hash!==hash)throw new ApiError('IDEMPOTENCY_CONFLICT',409,'Idempotency key was used for different input');
      const original=receipt.rows[0].response as CommandResult;
      await assertRecordVisible(c,ctx,kind,original.record.id);
      return {result:receipt.rows[0].response as CommandResult,replayed:true};
    }
    const record=await insertRecord(c,ctx,kind,payload),commandId=randomUUID();
    const auditEventId=await (options.audit??appendAudit)(c,ctx,{kind,record,action:'create',commandId,beforeRevision:null});
    const result={record,commandId,auditEventId};
    await c.query('INSERT INTO roof_ops.command_receipt(tenant_id,entity_id,subject,kind,key,request_hash,response) VALUES($1,$2,$3,$4,$5,$6,$7)',[...identity,hash,JSON.stringify(result)]);
    return {result,replayed:false};
  }));
}
export async function editRecord(pool:Pool,ctx:RequestContext,request:UpdateRequest,options:CommandOptions={}):Promise<CommandResult>{
  requireGrant(ctx,`${recordKind(request.kind)}:update`);
  return retryTransaction(()=>withScope(pool,ctx,async c=>{
    const record=await updateRecord(c,ctx,request.kind,request.id,request.expectedRevision,request.payload),commandId=randomUUID();
    const auditEventId=await (options.audit??appendAudit)(c,ctx,{kind:request.kind,record,action:'update',commandId,beforeRevision:request.expectedRevision});
    return {record,commandId,auditEventId};
  }));
}
