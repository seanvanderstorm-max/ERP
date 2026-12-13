import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantAId,entityAId,branchAId,tenantBWriter} from './helpers/principals.js';
import {enrollControlOperator,signControlOperatorEnrollment,signControlOperatorEnrollmentApproval,signControlOperatorRequest} from '../src/db/control-operator-auth.js';
import {prepareTenantFeatureEntitlement,reviewTenantFeatureEntitlement} from '../src/tenant-entitlements/control.js';
import {withScope} from '../src/db/scope.js';

test('tenant entitlements require signed preparation, independent review and atomic revision history',async()=>{
 const db=await setupDatabase();
 try{
  const tenantId=randomUUID(),tenantContext={...tenantAWriter,tenantId,requestId:randomUUID()};
  await withScope(db.owner,tenantContext,client=>client.query('INSERT INTO roof_ops.tenant(id,slug) VALUES($1,$2)',
    [tenantId,'p11i-control-'+randomUUID()]));
  const firstKey=generateKeyPairSync('ed25519'),secondKey=generateKeyPairSync('ed25519'),thirdKey=generateKeyPairSync('ed25519');
  const operators=[firstKey,secondKey,thirdKey].map((pair,index)=>({id:`p11i-operator-${index}-${randomUUID()}`,
    privateKey:pair.privateKey.export({type:'pkcs8',format:'pem'}).toString(),
    publicKey:pair.publicKey.export({type:'spki',format:'pem'}).toString()}));
  const operatorOne=operators[0]!,operatorTwo=operators[1]!,operatorThree=operators[2]!;
  for(const [index,operator] of operators.entries()){
   const identityMemberId=randomUUID();
   await db.owner.query(`INSERT INTO roof_ops.identity_member
    (id,issuer,provider_subject,tenant_id,entity_id,branch_ids,grants)
    VALUES($1,'https://tenant-entitlement.example.test',$2,$3,$4,$5,$6)`,
    [identityMemberId,`operator-${index}-${randomUUID()}`,tenantAId,entityAId,[branchAId],['scope:read']]);
   const request={operatorId:operator.id,identityMemberId,publicKeyPem:operator.publicKey,enrolledBy:'synthetic-root',
    reason:'Synthetic P11I control test',requestId:randomUUID()};
   const approvalOperator=index===0?null:operatorOne;
   await enrollControlOperator(db.owner,{...request,proofSignature:signControlOperatorEnrollment(request,operator.privateKey),
    approvalOperatorId:approvalOperator?.id??null,
    approvalSignature:approvalOperator?signControlOperatorEnrollmentApproval(request,approvalOperator.id,approvalOperator.privateKey):null});
  }
  const sign=(operator:typeof operators[number],payload:Record<string,unknown>)=>{
    const {signature:_signature,...unsigned}=payload;
    return signControlOperatorRequest({operatorId:operator.id,...unsigned},operator.privateKey);
  };
  const currentRevision=async(featureCode:string)=>(await withScope(db.owner,tenantContext,async client=>
    (await client.query('SELECT revision FROM roof_ops.tenant_feature_entitlement WHERE tenant_id=$1 AND feature_code=$2',[tenantId,featureCode])).rows[0]?.revision??0));
  const prepare=(operator:typeof operators[number],featureCode:string,expectedRevision:number,requestId=randomUUID(),reason='Synthetic entitlement assignment')=>
    sign(operator,{action:'prepare-entitlement',tenantId,featureCode,state:'enabled',effectiveAt:new Date(Date.now()-60_000).toISOString(),
      expiresAt:null,expectedRevision,requestId,reason});
  const review=(operator:typeof operators[number],requestId:string,decision:'approve'|'reject',reason='Synthetic independent review')=>
    sign(operator,{action:'review-entitlement',tenantId,requestId,decision,reason});

  const revision=await currentRevision('core.accounting'),requestId=randomUUID(),prepared=prepare(operatorOne,'core.accounting',revision,requestId);
  const pending=await prepareTenantFeatureEntitlement(db.owner,prepared);
  assert.equal(pending.status,'pending');assert.equal(pending.preparedBy,operatorOne.id);
  assert.equal((await prepareTenantFeatureEntitlement(db.owner,prepared)).status,'pending','An exact signed preparation replay is idempotent.');
  await assert.rejects(prepareTenantFeatureEntitlement(db.owner,sign(operatorOne,{...prepared,reason:'Changed reason'})),
    {code:'TENANT_ENTITLEMENT_REQUEST_ID_REUSED'});
  await assert.rejects(prepareTenantFeatureEntitlement(db.owner,sign(operatorTwo,prepared as unknown as Record<string,unknown>)),
    {code:'CONTROL_OPERATOR_SIGNATURE_INVALID'});
  await assert.rejects(reviewTenantFeatureEntitlement(db.owner,review(operatorOne,requestId,'approve')),
    {code:'TENANT_ENTITLEMENT_REVIEWER_MUST_DIFFER'});
  const approvedRequest=review(operatorTwo,requestId,'approve');
  const approved=await reviewTenantFeatureEntitlement(db.owner,approvedRequest);
  assert.equal(approved.status,'approved');assert.equal(approved.revision,revision+1);assert.equal(approved.reviewedBy,operatorTwo.id);
  assert.deepEqual(await reviewTenantFeatureEntitlement(db.owner,approvedRequest),approved,'An exact signed review replay returns its recorded result.');
  await assert.rejects(reviewTenantFeatureEntitlement(db.owner,review(operatorThree,requestId,'reject')),
    {code:'TENANT_ENTITLEMENT_CHANGE_ALREADY_REVIEWED'});
  const history=await withScope(db.owner,tenantContext,client=>client.query(`SELECT event_type,actor,revision
    FROM roof_ops.tenant_feature_entitlement_change_event WHERE tenant_id=$1 AND request_id=$2 ORDER BY created_at,id`,[tenantId,requestId]));
  assert.deepEqual(history.rows.map(row=>[row.event_type,row.actor,row.revision]),[
    ['prepared',operatorOne.id,null],['approved',operatorTwo.id,revision+1]]);
  const entitlement=(await withScope(db.owner,tenantContext,client=>client.query(`SELECT state,revision,operator_id,request_id
    FROM roof_ops.tenant_feature_entitlement WHERE tenant_id=$1 AND feature_code='core.accounting'`,[tenantId]))).rows[0];
  assert.deepEqual(entitlement,{state:'enabled',revision:revision+1,operator_id:operatorTwo.id,request_id:requestId});
  const effectiveEvent=(await withScope(db.owner,tenantContext,client=>client.query(`SELECT state,revision,operator_id,request_id
    FROM roof_ops.tenant_feature_entitlement_event WHERE tenant_id=$1 AND request_id=$2`,[tenantId,requestId]))).rows[0];
  assert.deepEqual(effectiveEvent,{state:'enabled',revision:revision+1,operator_id:operatorTwo.id,request_id:requestId});

  const rejectedId=randomUUID(),rejectedPrepare=prepare(operatorOne,'claims.supplements',await currentRevision('claims.supplements'),rejectedId);
  await prepareTenantFeatureEntitlement(db.owner,rejectedPrepare);
  await assert.rejects(prepareTenantFeatureEntitlement(db.owner,prepare(operatorThree,'claims.supplements',0)),
    {code:'TENANT_ENTITLEMENT_CHANGE_CONFLICT'});
  assert.equal((await reviewTenantFeatureEntitlement(db.owner,review(operatorThree,rejectedId,'reject'))).status,'rejected');
  assert.equal(await currentRevision('claims.supplements'),0,'A rejected change does not write an entitlement.');

  const staleFeature='tenant.export',staleExpected=await currentRevision(staleFeature),staleId=randomUUID();
  await prepareTenantFeatureEntitlement(db.owner,prepare(operatorOne,staleFeature,staleExpected,staleId));
  await withScope(db.owner,tenantContext,async client=>{
    const exists=await client.query(`SELECT revision FROM roof_ops.tenant_feature_entitlement WHERE tenant_id=$1 AND feature_code=$2 FOR UPDATE`,[tenantId,staleFeature]);
    if(exists.rowCount)await client.query(`UPDATE roof_ops.tenant_feature_entitlement SET revision=$3,request_id=$4
      WHERE tenant_id=$1 AND feature_code=$2`,[tenantId,staleFeature,exists.rows[0].revision+1,randomUUID()]);
    else await client.query(`INSERT INTO roof_ops.tenant_feature_entitlement
      (tenant_id,feature_code,state,revision,effective_at,operator_id,reason,request_id)
      VALUES($1,$2,'disabled',1,clock_timestamp(),'synthetic-stale-test','Synthetic concurrent revision',$3)`,[tenantId,staleFeature,randomUUID()]);
  });
  await assert.rejects(reviewTenantFeatureEntitlement(db.owner,review(operatorTwo,staleId,'approve')),
    {code:'TENANT_ENTITLEMENT_REVISION_CONFLICT'});
  assert.equal((await reviewTenantFeatureEntitlement(db.owner,review(operatorTwo,staleId,'reject'))).status,'rejected',
    'A stale request can be closed without overwriting the newer entitlement.');

  const base={operatorId:operatorOne.id,action:'prepare-entitlement',tenantId,featureCode:'core.roofing',state:'enabled',
    effectiveAt:'2025-02-30T00:00:00Z',expiresAt:null,expectedRevision:0,requestId:randomUUID(),reason:'Invalid calendar date'};
  await assert.rejects(prepareTenantFeatureEntitlement(db.owner,sign(operatorOne,base)),{code:'INVALID_REQUEST'});
  await assert.rejects(prepareTenantFeatureEntitlement(db.owner,sign(operatorOne,{...base,featureCode:'unknown.feature',effectiveAt:new Date().toISOString()})),
    {code:'INVALID_REQUEST'});
  const expired={...base,effectiveAt:new Date(Date.now()+60_000).toISOString(),expiresAt:new Date().toISOString()};
  await assert.rejects(prepareTenantFeatureEntitlement(db.owner,sign(operatorOne,expired)),{code:'INVALID_REQUEST'});
  const missingTenant=sign(operatorOne,{...base,tenantId:randomUUID(),effectiveAt:new Date().toISOString()});
  await assert.rejects(prepareTenantFeatureEntitlement(db.owner,missingTenant),{code:'TENANT_NOT_FOUND'});

  const otherTenant=await withScope(db.owner,tenantBWriter,client=>client.query(`SELECT id FROM roof_ops.tenant_feature_entitlement_change_request WHERE tenant_id=$1`,[tenantBWriter.tenantId]));
  assert.equal(otherTenant.rowCount,0,'A different tenant cannot see this control request.');
  await assert.rejects(withScope(db.pool,tenantContext,client=>client.query('SELECT id FROM roof_ops.tenant_feature_entitlement_change_request')),/permission denied/i);
  await assert.rejects(withScope(db.pool,tenantContext,client=>client.query('SELECT id FROM roof_ops.tenant_feature_entitlement_change_event')),/permission denied/i);
  await assert.rejects(withScope(db.owner,tenantContext,client=>client.query('UPDATE roof_ops.tenant_feature_entitlement_change_request SET reason=\'tampered\' WHERE id=$1',[requestId])),/immutable/i);
  await assert.rejects(withScope(db.owner,tenantContext,client=>client.query('DELETE FROM roof_ops.tenant_feature_entitlement_change_event WHERE request_id=$1',[requestId])),/immutable/i);
  await assert.rejects(withScope(db.pool,tenantContext,client=>client.query('UPDATE roof_ops.tenant_feature_entitlement SET state=\'disabled\' WHERE tenant_id=$1',[tenantId])),/permission denied/i);
 }finally{await db.close();}
});
