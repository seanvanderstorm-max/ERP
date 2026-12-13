import {randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import {uuidPattern} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';

export const tenantActivationChecklistKeys=[
  'tenant_identity_verified',
  'legal_entity_reviewed',
  'initial_branches_reviewed',
  'owner_access_reviewed',
  'authentication_recovery_reviewed',
  'financial_effects_reviewed'
] as const;
export type TenantActivationChecklist=Record<typeof tenantActivationChecklistKeys[number],boolean>;
type TenantActivationReadinessInput=
  | {tenantId:string;action:'prepare';operator:string;operatorIdentityMemberId:string;reason:string;checklist:TenantActivationChecklist}
  | {tenantId:string;action:'approve';operator:string;operatorIdentityMemberId:string;reason:string;reviewId:string};

export function activationChecklistIsComplete(value:unknown):value is TenantActivationChecklist{
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const record=value as Record<string,unknown>,keys=Object.keys(record).sort();
  return keys.length===tenantActivationChecklistKeys.length&&
    [...tenantActivationChecklistKeys].sort().every(key=>keys.includes(key)&&record[key]===true);
}

function validChecklist(value:unknown):value is TenantActivationChecklist{
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const record=value as Record<string,unknown>,keys=Object.keys(record).sort();
  return keys.length===tenantActivationChecklistKeys.length&&
    [...tenantActivationChecklistKeys].sort().every(key=>keys.includes(key)&&typeof record[key]==='boolean');
}

export async function recordTenantActivationReadiness(pool:Pool,input:TenantActivationReadinessInput){
  const allowed=input?.action==='prepare'?['tenantId','action','operator','operatorIdentityMemberId','reason','checklist']:
    input?.action==='approve'?['tenantId','action','operator','operatorIdentityMemberId','reason','reviewId']:[];
  if(!input||Object.keys(input).some(key=>!allowed.includes(key))||!uuidPattern.test(input.tenantId)||
    !['prepare','approve'].includes(input.action)||typeof input.operator!=='string'||!input.operator.trim()||
    input.operator.length>200||input.operator.trim()!==input.operator||typeof input.reason!=='string'||
    typeof input.operatorIdentityMemberId!=='string'||!uuidPattern.test(input.operatorIdentityMemberId)||
    !input.reason.trim()||input.reason.length>500||input.reason.trim()!==input.reason||
    (input.action==='prepare'&&!validChecklist(input.checklist))||
    (input.action==='approve'&&!uuidPattern.test(input.reviewId)))
    throw new ApiError('INVALID_REQUEST',400,'Tenant, readiness action, operator and reason are required with an exact checklist or review ID');

  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const tenantId=input.tenantId.toLowerCase();
    await client.query("SELECT set_config('app.tenant_id',$1,true)",[tenantId]);
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['tenant-lifecycle',tenantId])]);
    if(!(await client.query('SELECT id FROM roof_ops.identity_member WHERE id=$1 AND disabled_at IS NULL FOR SHARE',[input.operatorIdentityMemberId])).rowCount)
      throw new ApiError('CONTROL_OPERATOR_IDENTITY_INACTIVE',409,'The readiness actor must be an active RoofUs member');
    const tenant=(await client.query('SELECT lifecycle_state FROM roof_ops.tenant WHERE id=$1 FOR UPDATE',[tenantId])).rows[0];
    if(!tenant)throw new ApiError('NOT_FOUND',404,'Tenant not found');
    if(tenant.lifecycle_state!=='provisioning')throw new ApiError('TENANT_LIFECYCLE_CONFLICT',409,'Activation readiness can only be recorded while the tenant is provisioning');

    if(input.action==='prepare'){
      const reviewId=randomUUID(),eventId=randomUUID();
      await client.query(`INSERT INTO roof_ops.tenant_activation_readiness_event
        (id,review_id,tenant_id,event_type,prepared_by,actor,checklist,reason,prepared_by_identity_member_id,actor_identity_member_id)
        VALUES($1,$2,$3,'prepared',$4,$4,$5::jsonb,$6,$7,$7)`,
        [eventId,reviewId,tenantId,input.operator,JSON.stringify(input.checklist),input.reason,input.operatorIdentityMemberId]);
      await client.query('COMMIT');
      return {id:eventId,reviewId,tenantId,eventType:'prepared',ready:activationChecklistIsComplete(input.checklist)};
    }

    const latest=(await client.query(`SELECT id,review_id,prepared_by,checklist,prepared_by_identity_member_id
      FROM roof_ops.tenant_activation_readiness_event
      WHERE tenant_id=$1 AND event_type='prepared'
      ORDER BY created_at DESC,id DESC LIMIT 1`,[tenantId])).rows[0];
    if(!latest)throw new ApiError('TENANT_ACTIVATION_REVIEW_REQUIRED',409,'Prepare a tenant activation readiness checklist before approval');
    if(latest.review_id!==input.reviewId.toLowerCase())throw new ApiError('TENANT_ACTIVATION_REVIEW_STALE',409,'Only the latest readiness checklist can be approved');
    if(!activationChecklistIsComplete(latest.checklist))throw new ApiError('TENANT_ACTIVATION_READINESS_INCOMPLETE',409,'Every activation readiness item must be reviewed before approval');
    if(latest.prepared_by===input.operator)throw new ApiError('TENANT_ACTIVATION_REVIEWER_MUST_DIFFER',409,'A different operator must review the activation checklist');
    const exists=await client.query(`SELECT id FROM roof_ops.tenant_activation_readiness_event
      WHERE tenant_id=$1 AND review_id=$2 AND event_type='approved'`,[tenantId,latest.review_id]);
    if(exists.rowCount)throw new ApiError('TENANT_ACTIVATION_REVIEW_ALREADY_APPROVED',409,'This readiness checklist already has an approval');
    const eventId=randomUUID();
    await client.query(`INSERT INTO roof_ops.tenant_activation_readiness_event
      (id,review_id,tenant_id,event_type,prepared_by,actor,checklist,reason,prepared_by_identity_member_id,actor_identity_member_id)
      VALUES($1,$2,$3,'approved',$4,$5,$6::jsonb,$7,$8,$9)`,
      [eventId,latest.review_id,tenantId,latest.prepared_by,input.operator,JSON.stringify(latest.checklist),input.reason,
        latest.prepared_by_identity_member_id,input.operatorIdentityMemberId]);
    await client.query('COMMIT');
    return {id:eventId,reviewId:latest.review_id,tenantId,eventType:'approved',preparedBy:latest.prepared_by,approvedBy:input.operator};
  }catch(error){
    try{await client.query('ROLLBACK');}catch{/* Preserve the original readiness failure. */}
    throw error;
  }finally{client.release();}
}
