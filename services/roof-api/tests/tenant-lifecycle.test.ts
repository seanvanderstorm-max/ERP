import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {createApp} from '../src/http/app.js';
import {createIdentityService,identityEnvironment} from '../src/auth/identity.js';
import {transitionTenantLifecycle} from '../src/db/tenant-lifecycle.js';
import {recordTenantActivationReadiness,type TenantActivationChecklist} from '../src/db/tenant-activation-readiness.js';
import {bootstrapCompany} from '../scripts/bootstrap-company.js';
import {setupDatabase} from './helpers/database.js';
import {testIssuer} from './helpers/issuer.js';
import {tenantAWriter,tenantBWriter,branchAId,branchA2Id} from './helpers/principals.js';
import {provisionMembership} from '../scripts/provision-identity.js';
import {withScope} from '../src/db/scope.js';

test('tenant suspension revokes sessions and requires a new sign-in after resume',async()=>{
  const db=await setupDatabase(),issuer=await testIssuer();
  const origin='http://127.0.0.1:31871';
  const identity=await createIdentityService(db.pool,identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,
    ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}));
  const app=createApp({pool:db.pool,identity});
  const issueSession=async(memberId:string)=>{
    const token=randomBytes(32).toString('base64url'),tokenHash=createHash('sha256').update(token).digest('base64url');
    await db.owner.query('INSERT INTO roof_ops.identity_session(token_hash,member_id) VALUES($1,$2)',[tokenHash,memberId]);
    return {token,headers:{cookie:`roof_session=${token}`}};
  };
  try{
    const membership=await provisionMembership(db.owner,{issuer:issuer.url,subject:'tenant-lifecycle-owner',tenantId:tenantAWriter.tenantId,
      entityId:tenantAWriter.entityId,branchIds:[branchAId,branchA2Id],grants:['documents:read'],operator:'lifecycle-test',reason:'Synthetic lifecycle integration'});
    const first=await issueSession(membership.id);
    assert.equal((await app.inject({url:'/auth/session',headers:first.headers})).statusCode,200);
    const suspended=await transitionTenantLifecycle(db.owner,{tenantId:tenantAWriter.tenantId,action:'suspend',operator:'synthetic-controller',operatorIdentityMemberId:membership.id,reason:'Synthetic tenant suspension test'});
    assert.equal(suspended.previousState,'active');assert.equal(suspended.nextState,'suspended');assert.equal(suspended.revokedSessions,1);
    assert.equal((await app.inject({url:'/auth/session',headers:first.headers})).statusCode,401);

    // Model a login callback racing suspension: even a session created after revocation
    // remains unusable while the tenant is suspended.
    const second=await issueSession(membership.id);
    assert.equal((await app.inject({url:'/v1/documents/recovery-basis',headers:second.headers})).statusCode,401);
    const resumed=await transitionTenantLifecycle(db.owner,{tenantId:tenantAWriter.tenantId,action:'resume',operator:'synthetic-controller',operatorIdentityMemberId:membership.id,reason:'Synthetic tenant resume test'});
    assert.equal(resumed.previousState,'suspended');assert.equal(resumed.nextState,'active');assert.equal(resumed.revokedSessions,1);
    assert.equal((await app.inject({url:'/auth/session',headers:second.headers})).statusCode,401,'A session present during suspension must stay revoked after resume');
    const fresh=await issueSession(membership.id);
    assert.equal((await app.inject({url:'/auth/session',headers:fresh.headers})).statusCode,200);

    await assert.rejects(transitionTenantLifecycle(db.owner,{tenantId:tenantAWriter.tenantId,action:'resume',operator:'synthetic-controller',operatorIdentityMemberId:membership.id,reason:'Invalid repeated resume'}),{code:'TENANT_LIFECYCLE_CONFLICT'});
    const own=await withScope(db.pool,tenantAWriter,c=>c.query('SELECT previous_state,next_state,operator,reason FROM roof_ops.tenant_lifecycle_event ORDER BY created_at'));
    assert.deepEqual(own.rows.map(r=>[r.previous_state,r.next_state]),[['active','suspended'],['suspended','active']]);
    const other=await withScope(db.pool,tenantBWriter,c=>c.query('SELECT id FROM roof_ops.tenant_lifecycle_event'));
    assert.equal(other.rowCount,0,'Tenant lifecycle history must remain isolated by tenant RLS');
    await assert.rejects(withScope(db.pool,tenantAWriter,c=>c.query("UPDATE roof_ops.tenant SET lifecycle_state='suspended' WHERE id=$1",[tenantAWriter.tenantId])),/permission denied/i);
    await assert.rejects(withScope(db.pool,tenantAWriter,c=>c.query('DELETE FROM roof_ops.tenant_lifecycle_event')),/permission denied/i);
  }finally{await app.close();await issuer.close();await db.close();}
});

test('new tenants remain unable to sign in until an operator activates them',async()=>{
  const db=await setupDatabase(),issuer=await testIssuer(),origin='http://127.0.0.1:31872';
  const identity=await createIdentityService(db.pool,identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,
    ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}));
  const app=createApp({pool:db.pool,identity});
  const issueSession=async(memberId:string)=>{
    const token=randomBytes(32).toString('base64url'),tokenHash=createHash('sha256').update(token).digest('base64url');
    await db.owner.query('INSERT INTO roof_ops.identity_session(token_hash,member_id) VALUES($1,$2)',[tokenHash,memberId]);
    return {token,headers:{cookie:`roof_session=${token}`}};
  };
  try{
    const slug='provisioning-'+randomBytes(5).toString('hex');
    const company=await bootstrapCompany(db.owner,{tenantSlug:slug,entityCode:'PILOT',entityName:'Synthetic Provisioning Pilot',
      branches:[{code:'NORTH',name:'North'}],owner:{issuer:issuer.url,subject:'provisioning-owner',operator:'provisioning-test',reason:'Synthetic new tenant activation'}});
    const actorMember=async(label:string)=>{const id=randomUUID();await db.owner.query(`INSERT INTO roof_ops.identity_member
      (id,issuer,provider_subject,tenant_id,entity_id,branch_ids,grants)
      VALUES($1,'https://control-operator.example.test',$2,$3,$4,$5,$6)`,
      [id,label+'-'+id,tenantAWriter.tenantId,tenantAWriter.entityId,[branchAId,branchA2Id],['scope:read']]);return id;};
    const preparerMemberId=await actorMember('preparer'),reviewerMemberId=await actorMember('reviewer');
    const ctx={subject:'provisioning-test',tenantId:company.tenantId,entityId:company.entityId,branchIds:company.branchIds,grants:[],requestId:'provisioning-test'};
    const state=await withScope(db.owner,ctx,c=>c.query('SELECT lifecycle_state FROM roof_ops.tenant WHERE id=$1',[company.tenantId]));
    assert.equal(state.rows[0]?.lifecycle_state,'provisioning');
    const before=await issueSession(company.memberId);
    assert.equal((await app.inject({url:'/auth/session',headers:before.headers})).statusCode,401,'Provisioning workspaces are denied until explicitly activated');

    await assert.rejects(transitionTenantLifecycle(db.owner,{tenantId:company.tenantId,action:'activate',operator:'synthetic-controller',operatorIdentityMemberId:preparerMemberId,reason:'Missing readiness review'}),
      {code:'TENANT_ACTIVATION_REVIEW_REQUIRED'});
    const incomplete:TenantActivationChecklist={tenant_identity_verified:true,legal_entity_reviewed:true,initial_branches_reviewed:true,
      owner_access_reviewed:true,authentication_recovery_reviewed:true,financial_effects_reviewed:false};
    const blocked=await recordTenantActivationReadiness(db.owner,{tenantId:company.tenantId,action:'prepare',operator:'synthetic-preparer',operatorIdentityMemberId:preparerMemberId,
      reason:'Synthetic checklist with one unresolved requirement',checklist:incomplete});
    await assert.rejects(recordTenantActivationReadiness(db.owner,{tenantId:company.tenantId,action:'approve',operator:'synthetic-reviewer',operatorIdentityMemberId:reviewerMemberId,
      reason:'Attempt to approve incomplete checklist',reviewId:blocked.reviewId}),{code:'TENANT_ACTIVATION_READINESS_INCOMPLETE'});

    const complete:TenantActivationChecklist={...incomplete,financial_effects_reviewed:true};
    const prepared=await recordTenantActivationReadiness(db.owner,{tenantId:company.tenantId,action:'prepare',operator:'synthetic-preparer',operatorIdentityMemberId:preparerMemberId,
      reason:'All synthetic activation requirements were checked',checklist:complete});
    await assert.rejects(recordTenantActivationReadiness(db.owner,{tenantId:company.tenantId,action:'approve',operator:'synthetic-preparer',operatorIdentityMemberId:preparerMemberId,
      reason:'Preparer cannot approve their own checklist',reviewId:prepared.reviewId}),{code:'TENANT_ACTIVATION_REVIEWER_MUST_DIFFER'});
    const approval=await recordTenantActivationReadiness(db.owner,{tenantId:company.tenantId,action:'approve',operator:'synthetic-reviewer',operatorIdentityMemberId:reviewerMemberId,
      reason:'Independent synthetic activation review passed',reviewId:prepared.reviewId});
    await assert.rejects(transitionTenantLifecycle(db.owner,{tenantId:company.tenantId,action:'activate',operator:'synthetic-reviewer',operatorIdentityMemberId:reviewerMemberId,reason:'Reviewer cannot activate'}),
      {code:'TENANT_ACTIVATION_REVIEW_REQUIRED'});
    const activated=await transitionTenantLifecycle(db.owner,{tenantId:company.tenantId,action:'activate',operator:'synthetic-preparer',operatorIdentityMemberId:preparerMemberId,reason:'Activate after separate review'});
    assert.equal(activated.previousState,'provisioning');assert.equal(activated.nextState,'active');assert.equal(activated.revokedSessions,1);
    assert.equal(activated.activationApprovalEventId,approval.id,'Activation must be linked to the exact independent approval event');
    assert.equal((await app.inject({url:'/auth/session',headers:before.headers})).statusCode,401,'Activation must not restore a session created during provisioning');
    const fresh=await issueSession(company.memberId);
    assert.equal((await app.inject({url:'/auth/session',headers:fresh.headers})).statusCode,200);
    const audit=await withScope(db.pool,ctx,c=>c.query('SELECT previous_state,next_state,operator,reason,activation_approval_event_id,operator_identity_member_id FROM roof_ops.tenant_lifecycle_event'));
    assert.deepEqual(audit.rows.map(r=>[r.previous_state,r.next_state]),[['provisioning','active']]);
    assert.equal(audit.rows[0]?.activation_approval_event_id,approval.id);
    assert.equal(audit.rows[0]?.operator_identity_member_id,preparerMemberId);
    const readiness=await withScope(db.pool,ctx,c=>c.query('SELECT event_type,actor,review_id,prepared_by_identity_member_id,actor_identity_member_id FROM roof_ops.tenant_activation_readiness_event ORDER BY created_at,id'));
    assert.deepEqual(readiness.rows.map(r=>r.event_type),['prepared','prepared','approved']);
    assert.notEqual(readiness.rows[2]?.actor,readiness.rows[1]?.actor);
    assert.deepEqual(readiness.rows.map(r=>[r.prepared_by_identity_member_id,r.actor_identity_member_id]),[
      [preparerMemberId,preparerMemberId],[preparerMemberId,preparerMemberId],[preparerMemberId,reviewerMemberId]]);
    const other=await withScope(db.pool,tenantBWriter,c=>c.query('SELECT id FROM roof_ops.tenant_activation_readiness_event'));
    assert.equal(other.rowCount,0,'Activation readiness history must remain tenant isolated');
    await assert.rejects(withScope(db.pool,ctx,c=>c.query('DELETE FROM roof_ops.tenant_activation_readiness_event')),/permission denied/i);
    await assert.rejects(transitionTenantLifecycle(db.owner,{tenantId:company.tenantId,action:'activate',operator:'synthetic-controller',operatorIdentityMemberId:preparerMemberId,reason:'Duplicate activation'}),{code:'TENANT_LIFECYCLE_CONFLICT'});
  }finally{await app.close();await issuer.close();await db.close();}
});
