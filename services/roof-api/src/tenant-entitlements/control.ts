import {createHash,randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import {uuidPattern} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {verifyControlOperatorRequest} from '../db/control-operator-auth.js';
import {tenantFeatureCatalog,type TenantFeatureCode} from './catalog.js';

type PrepareRequest={operatorId:string;signature:string;action:'prepare-entitlement';tenantId:string;featureCode:string;
  state:'enabled'|'disabled';effectiveAt:string;expiresAt:string|null;expectedRevision:number;requestId:string;reason:string};
type ReviewRequest={operatorId:string;signature:string;action:'review-entitlement';tenantId:string;requestId:string;
  decision:'approve'|'reject';reason:string};
const exact=(value:Record<string,unknown>,keys:string[])=>Object.keys(value).sort().join(',')===[...keys].sort().join(',');
const isRecord=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype;
const reasonValid=(value:unknown):value is string=>typeof value==='string'&&value.trim()===value&&value.length>=1&&value.length<=500;
const operatorValid=(value:unknown):value is string=>typeof value==='string'&&value.trim()===value&&value.length>=1&&value.length<=200;
const timePattern=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
function timestamp(value:unknown,field:string):{date:Date;iso:string}{
  if(typeof value!=='string'||!timePattern.test(value))throw new ApiError('INVALID_REQUEST',400,`${field} must be an ISO timestamp with an explicit timezone`);
  const parts=value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/);
  if(!parts)throw new ApiError('INVALID_REQUEST',400,`${field} is invalid`);
  const year=Number(parts[1]),month=Number(parts[2]),day=Number(parts[3]),
    hour=Number(parts[4]),minute=Number(parts[5]),second=Number(parts[6]);
  const daysInMonth=new Date(Date.UTC(year,month,0)).getUTCDate();
  if(month<1||month>12||day<1||day>daysInMonth||hour>23||minute>59||second>59)
    throw new ApiError('INVALID_REQUEST',400,`${field} is invalid`);
  const date=new Date(value);
  if(!Number.isFinite(date.getTime()))throw new ApiError('INVALID_REQUEST',400,`${field} is invalid`);
  return {date,iso:date.toISOString()};
}
function featureCode(value:unknown):value is TenantFeatureCode{
  return typeof value==='string'&&tenantFeatureCatalog.some(item=>item.code===value);
}
function payloadHash(value:Omit<PrepareRequest,'signature'>,effectiveAt:string,expiresAt:string|null){
  return createHash('sha256').update(JSON.stringify([value.operatorId,value.tenantId.toLowerCase(),value.featureCode,
    value.state,effectiveAt,expiresAt,value.expectedRevision,value.requestId.toLowerCase(),value.reason])).digest('hex');
}
function validatePrepare(raw:unknown):{request:PrepareRequest;effectiveAt:string;expiresAt:string|null;hash:string}{
  if(!isRecord(raw)||!exact(raw,['action','effectiveAt','expiresAt','expectedRevision','featureCode','operatorId','reason','requestId','signature','state','tenantId'])||
    raw.action!=='prepare-entitlement'||!operatorValid(raw.operatorId)||!reasonValid(raw.reason)||
    typeof raw.tenantId!=='string'||!uuidPattern.test(raw.tenantId)||!uuidPattern.test(String(raw.requestId))||
    !featureCode(raw.featureCode)||!['enabled','disabled'].includes(String(raw.state))||
    !Number.isSafeInteger(raw.expectedRevision)||Number(raw.expectedRevision)<0||Number(raw.expectedRevision)>2147483646||
    typeof raw.signature!=='string')
    throw new ApiError('INVALID_REQUEST',400,'An exact signed entitlement preparation request is required');
  const effective=timestamp(raw.effectiveAt,'effectiveAt');
  const expires=raw.expiresAt===null?null:timestamp(raw.expiresAt,'expiresAt');
  if(expires&&expires.date<=effective.date)throw new ApiError('INVALID_REQUEST',400,'expiresAt must be later than effectiveAt');
  const request=raw as unknown as PrepareRequest;
  const normalized={...request,tenantId:request.tenantId.toLowerCase(),requestId:request.requestId.toLowerCase()};
  return {request:normalized,effectiveAt:effective.iso,expiresAt:expires?.iso??null,
    hash:payloadHash(normalized,effective.iso,expires?.iso??null)};
}
function validateReview(raw:unknown):ReviewRequest{
  if(!isRecord(raw)||!exact(raw,['action','decision','operatorId','reason','requestId','signature','tenantId'])||
    raw.action!=='review-entitlement'||!operatorValid(raw.operatorId)||!reasonValid(raw.reason)||
    typeof raw.tenantId!=='string'||!uuidPattern.test(raw.tenantId)||!uuidPattern.test(String(raw.requestId))||
    !['approve','reject'].includes(String(raw.decision))||typeof raw.signature!=='string')
    throw new ApiError('INVALID_REQUEST',400,'An exact signed entitlement review request is required');
  return {...raw,tenantId:(raw.tenantId as string).toLowerCase(),requestId:(raw.requestId as string).toLowerCase()} as ReviewRequest;
}
function mapUnique(error:unknown):never{
  if((error as {code?:string})?.code==='23505')throw new ApiError('TENANT_ENTITLEMENT_CHANGE_CONFLICT',409,'This entitlement change conflicts with an existing request');
  throw error;
}
async function start(pool:Pool){const client=await pool.connect();try{await client.query('BEGIN');return client;}catch(error){client.release();throw error;}}
async function finish(client:Awaited<ReturnType<typeof start>>,error?:unknown){
  try{if(error)await client.query('ROLLBACK');else await client.query('COMMIT');}
  catch(rollbackError){if(!error)throw rollbackError;}
  finally{client.release();}
}
async function lockFeature(client:Awaited<ReturnType<typeof start>>,tenantId:string,feature:string){
  await client.query("SELECT set_config('app.tenant_id',$1,true)",[tenantId]);
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['tenant-entitlement',tenantId,feature])]);
}

export async function prepareTenantFeatureEntitlement(pool:Pool,raw:unknown){
  const {request,effectiveAt,expiresAt,hash}=validatePrepare(raw),client=await start(pool);
  try{
    const operator=await verifyControlOperatorRequest(client,request,true);
    await lockFeature(client,request.tenantId,request.featureCode);
    if(!(await client.query('SELECT id FROM roof_ops.tenant WHERE id=$1',[request.tenantId])).rowCount)
      throw new ApiError('TENANT_NOT_FOUND',404,'The tenant was not found');
    const existing=(await client.query<{payload_hash:string;prepared_by:string}>(`SELECT payload_hash,prepared_by
      FROM roof_ops.tenant_feature_entitlement_change_request WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[request.tenantId,request.requestId])).rows[0];
    if(existing){
      if(existing.payload_hash!==hash)throw new ApiError('TENANT_ENTITLEMENT_REQUEST_ID_REUSED',409,'This request ID was already used for a different entitlement change');
      const events=(await client.query<{event_type:string;revision:number|null;actor:string;reason:string}>(`SELECT event_type,revision,actor,reason
        FROM roof_ops.tenant_feature_entitlement_change_event WHERE tenant_id=$1 AND request_id=$2 ORDER BY created_at,id`,[request.tenantId,request.requestId])).rows;
      await finish(client);
      return {requestId:request.requestId,tenantId:request.tenantId,featureCode:request.featureCode,
        status:events.some(row=>row.event_type==='approved')?'approved':events.some(row=>row.event_type==='rejected')?'rejected':'pending',
        expectedRevision:request.expectedRevision,preparedBy:existing.prepared_by,events};
    }
    const current=(await client.query<{revision:number}>(`SELECT revision FROM roof_ops.tenant_feature_entitlement
      WHERE tenant_id=$1 AND feature_code=$2 FOR UPDATE`,[request.tenantId,request.featureCode])).rows[0]?.revision??0;
    if(current!==request.expectedRevision)throw new ApiError('TENANT_ENTITLEMENT_REVISION_CONFLICT',409,'The entitlement changed after this request was prepared; reload and prepare it against the current revision');
    await client.query(`INSERT INTO roof_ops.tenant_feature_entitlement_change_request
      (id,tenant_id,feature_code,state,expected_revision,effective_at,expires_at,prepared_by,reason,payload_hash)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[request.requestId,request.tenantId,request.featureCode,request.state,
      request.expectedRevision,effectiveAt,expiresAt,operator,request.reason,hash]);
    await client.query(`INSERT INTO roof_ops.tenant_feature_entitlement_pending(tenant_id,feature_code,request_id)
      VALUES($1,$2,$3)`,[request.tenantId,request.featureCode,request.requestId]);
    await client.query(`INSERT INTO roof_ops.tenant_feature_entitlement_change_event
      (id,tenant_id,feature_code,request_id,event_type,actor,reason) VALUES($1,$2,$3,$4,'prepared',$5,$6)`,
      [randomUUID(),request.tenantId,request.featureCode,request.requestId,operator,request.reason]);
    await finish(client);
    return {requestId:request.requestId,tenantId:request.tenantId,featureCode:request.featureCode,status:'pending',
      expectedRevision:request.expectedRevision,preparedBy:operator};
  }catch(error){await finish(client,error);return mapUnique(error);}
}

export async function reviewTenantFeatureEntitlement(pool:Pool,raw:unknown){
  const request=validateReview(raw),client=await start(pool);
  try{
    const operator=await verifyControlOperatorRequest(client,request,true);
    await client.query("SELECT set_config('app.tenant_id',$1,true)",[request.tenantId]);
    const candidate=(await client.query<{feature_code:TenantFeatureCode}>(`SELECT feature_code
      FROM roof_ops.tenant_feature_entitlement_change_request WHERE tenant_id=$1 AND id=$2`,[request.tenantId,request.requestId])).rows[0];
    if(!candidate)throw new ApiError('TENANT_ENTITLEMENT_CHANGE_NOT_FOUND',404,'The entitlement change request was not found for this tenant');
    await lockFeature(client,request.tenantId,candidate.feature_code);
    const change=(await client.query<{feature_code:TenantFeatureCode;state:'enabled'|'disabled';expected_revision:number;
      effective_at:Date;expires_at:Date|null;prepared_by:string;reason:string}>(`SELECT feature_code,state,expected_revision,effective_at,expires_at,prepared_by,reason
      FROM roof_ops.tenant_feature_entitlement_change_request WHERE tenant_id=$1 AND id=$2 FOR UPDATE`,[request.tenantId,request.requestId])).rows[0];
    if(!change)throw new ApiError('TENANT_ENTITLEMENT_CHANGE_NOT_FOUND',404,'The entitlement change request was not found for this tenant');
    const prior=(await client.query<{event_type:string;actor:string;reason:string;revision:number|null}>(`SELECT event_type,actor,reason,revision
      FROM roof_ops.tenant_feature_entitlement_change_event WHERE tenant_id=$1 AND request_id=$2 AND event_type IN('approved','rejected')`,
      [request.tenantId,request.requestId])).rows[0];
    if(prior){
      if(prior.event_type===(request.decision==='approve'?'approved':'rejected')&&prior.actor===operator&&prior.reason===request.reason){
        await finish(client);
        return {requestId:request.requestId,tenantId:request.tenantId,featureCode:change.feature_code,
          status:prior.event_type,revision:prior.revision,preparedBy:change.prepared_by,reviewedBy:operator};
      }
      throw new ApiError('TENANT_ENTITLEMENT_CHANGE_ALREADY_REVIEWED',409,'This entitlement change has already been reviewed');
    }
    const pending=(await client.query('SELECT request_id FROM roof_ops.tenant_feature_entitlement_pending WHERE tenant_id=$1 AND feature_code=$2 FOR UPDATE',
      [request.tenantId,change.feature_code])).rows[0];
    if(pending?.request_id!==request.requestId)throw new ApiError('TENANT_ENTITLEMENT_CHANGE_NOT_PENDING',409,'This entitlement change is no longer pending');
    if(change.prepared_by===operator)throw new ApiError('TENANT_ENTITLEMENT_REVIEWER_MUST_DIFFER',409,'A different enrolled operator must review the entitlement change');
    let revision:number|null=null;
    if(request.decision==='approve'){
      const current=(await client.query<{revision:number}>(`SELECT revision FROM roof_ops.tenant_feature_entitlement
        WHERE tenant_id=$1 AND feature_code=$2 FOR UPDATE`,[request.tenantId,change.feature_code])).rows[0]?.revision??0;
      if(current!==change.expected_revision)throw new ApiError('TENANT_ENTITLEMENT_REVISION_CONFLICT',409,'The entitlement changed while approval was pending; reject this request and prepare a new revision');
      revision=current+1;
      await client.query(`INSERT INTO roof_ops.tenant_feature_entitlement
        (tenant_id,feature_code,state,revision,effective_at,expires_at,operator_id,reason,request_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
        ON CONFLICT(tenant_id,feature_code) DO UPDATE SET state=excluded.state,revision=excluded.revision,
          effective_at=excluded.effective_at,expires_at=excluded.expires_at,operator_id=excluded.operator_id,
          reason=excluded.reason,request_id=excluded.request_id,updated_at=clock_timestamp()`,
        [request.tenantId,change.feature_code,change.state,revision,change.effective_at,change.expires_at,operator,request.reason,request.requestId]);
      await client.query(`INSERT INTO roof_ops.tenant_feature_entitlement_event
        (id,tenant_id,feature_code,revision,state,effective_at,expires_at,operator_id,reason,request_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[randomUUID(),request.tenantId,change.feature_code,revision,
        change.state,change.effective_at,change.expires_at,operator,request.reason,request.requestId]);
    }
    await client.query(`INSERT INTO roof_ops.tenant_feature_entitlement_change_event
      (id,tenant_id,feature_code,request_id,event_type,actor,reason,revision)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[randomUUID(),request.tenantId,change.feature_code,request.requestId,
      request.decision==='approve'?'approved':'rejected',operator,request.reason,revision]);
    await client.query('DELETE FROM roof_ops.tenant_feature_entitlement_pending WHERE tenant_id=$1 AND feature_code=$2 AND request_id=$3',
      [request.tenantId,change.feature_code,request.requestId]);
    await finish(client);
    return {requestId:request.requestId,tenantId:request.tenantId,featureCode:change.feature_code,
      status:request.decision==='approve'?'approved':'rejected',revision,preparedBy:change.prepared_by,reviewedBy:operator};
  }catch(error){await finish(client,error);return mapUnique(error);}
}
