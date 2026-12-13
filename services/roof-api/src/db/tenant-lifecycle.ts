import {randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import {uuidPattern} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {activationChecklistIsComplete} from './tenant-activation-readiness.js';

export type TenantLifecycleAction='activate'|'suspend'|'resume';
export type TenantLifecycleInput={tenantId:string;action:TenantLifecycleAction;operator:string;operatorIdentityMemberId:string;reason:string};
export async function transitionTenantLifecycle(pool:Pool,input:TenantLifecycleInput){
  if(!input||Object.keys(input).some(k=>!['tenantId','action','operator','operatorIdentityMemberId','reason'].includes(k))||
    !uuidPattern.test(input.tenantId)||!['activate','suspend','resume'].includes(input.action)||
    typeof input.operator!=='string'||!input.operator.trim()||input.operator.length>200||input.operator.trim()!==input.operator||
    typeof input.operatorIdentityMemberId!=='string'||!uuidPattern.test(input.operatorIdentityMemberId)||
    typeof input.reason!=='string'||!input.reason.trim()||input.reason.length>500||input.reason.trim()!==input.reason)
    throw new ApiError('INVALID_REQUEST',400,'Tenant, lifecycle action, authenticated operator membership and reason are required');
  const client=await pool.connect(),requestId=randomUUID();
  try{
    await client.query('BEGIN');
    const tenantId=input.tenantId.toLowerCase();
    await client.query("SELECT set_config('app.tenant_id',$1,true)",[tenantId]);
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['tenant-lifecycle',tenantId])]);
    if(!(await client.query('SELECT id FROM roof_ops.identity_member WHERE id=$1 AND disabled_at IS NULL FOR SHARE',[input.operatorIdentityMemberId])).rowCount)
      throw new ApiError('CONTROL_OPERATOR_IDENTITY_INACTIVE',409,'The lifecycle actor must be an active RoofUs member');
    const current=(await client.query('SELECT lifecycle_state FROM roof_ops.tenant WHERE id=$1 FOR UPDATE',[tenantId])).rows[0]?.lifecycle_state;
    const {previous,next}=input.action==='activate'?{previous:'provisioning',next:'active'}:
      input.action==='suspend'?{previous:'active',next:'suspended'}:{previous:'suspended',next:'active'};
    if(!current)throw new ApiError('NOT_FOUND',404,'Tenant not found');
    if(current!==previous)throw new ApiError('TENANT_LIFECYCLE_CONFLICT',409,`Cannot ${input.action} a tenant in ${current} state`);
    let activationApprovalEventId:string|null=null;
    if(input.action==='activate'){
      const review=(await client.query(`SELECT p.prepared_by,p.checklist,a.id AS approval_event_id,a.actor AS reviewer
        FROM roof_ops.tenant_activation_readiness_event p
        LEFT JOIN roof_ops.tenant_activation_readiness_event a
          ON a.tenant_id=p.tenant_id AND a.review_id=p.review_id AND a.event_type='approved' AND a.checklist=p.checklist
        WHERE p.tenant_id=$1 AND p.event_type='prepared'
        ORDER BY p.created_at DESC,p.id DESC LIMIT 1`,[tenantId])).rows[0];
      if(!review||!activationChecklistIsComplete(review.checklist)||!review.approval_event_id||
        review.reviewer===input.operator||review.prepared_by===review.reviewer)
        throw new ApiError('TENANT_ACTIVATION_REVIEW_REQUIRED',409,'A complete readiness checklist approved by an independent reviewer is required before activation');
      activationApprovalEventId=review.approval_event_id;
    }
    await client.query('UPDATE roof_ops.tenant SET lifecycle_state=$2 WHERE id=$1',[tenantId,next]);
    const revoked=await client.query(`UPDATE roof_ops.identity_session s SET revoked_at=clock_timestamp()
      FROM roof_ops.identity_member m WHERE s.member_id=m.id AND m.tenant_id=$1 AND s.revoked_at IS NULL`,[tenantId]);
    const eventId=randomUUID();
    await client.query(`INSERT INTO roof_ops.tenant_lifecycle_event
      (id,tenant_id,previous_state,next_state,operator,reason,request_id,activation_approval_event_id,operator_identity_member_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[eventId,tenantId,previous,next,input.operator,input.reason,requestId,activationApprovalEventId,input.operatorIdentityMemberId]);
    await client.query('COMMIT');
    return {id:eventId,tenantId,previousState:previous,nextState:next,revokedSessions:revoked.rowCount??0,requestId,
      activationApprovalEventId};
  }catch(error){
    try{await client.query('ROLLBACK');}catch{/* Keep the original transition failure. */}
    throw error;
  }finally{client.release();}
}
