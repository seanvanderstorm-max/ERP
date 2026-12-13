import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter} from './helpers/principals.js';
import {createApp} from '../src/http/app.js';
import {withScope} from '../src/db/scope.js';
import {requireGrant} from '../src/auth/context.js';
import {ApiError} from '../src/domain/errors.js';
import {requireTenantFeature,tenantEntitlementSnapshot,tenantFeatureCatalog} from '../src/tenant-entitlements/catalog.js';

test('tenant feature entitlements are tenant-scoped and distinct from user permissions',async()=>{
 const db=await setupDatabase();
 const now=Date.now(),future=new Date(now+86_400_000),past=new Date(now-86_400_000);
 try{
  await withScope(db.owner,tenantAWriter,async client=>{
   await client.query('DELETE FROM roof_ops.tenant_feature_entitlement WHERE tenant_id=$1',[tenantAWriter.tenantId]);
   const entries=[
    ['core.roofing','enabled',new Date(now-60_000),null],
    ['core.accounting','disabled',new Date(now-60_000),null],
    ['service.lifecycle','enabled',future,null],
    ['ai.takeoff','enabled',new Date(now-172_800_000),past],
   ] as const;
   for(const [feature,state,effectiveAt,expiresAt] of entries){
    const requestId=randomUUID();
    await client.query(`INSERT INTO roof_ops.tenant_feature_entitlement
      (tenant_id,feature_code,state,revision,effective_at,expires_at,operator_id,reason,request_id)
      VALUES($1,$2,$3,1,$4,$5,'synthetic-entitlement-test','Synthetic entitlement matrix',$6)`,
      [tenantAWriter.tenantId,feature,state,effectiveAt,expiresAt,requestId]);
   }
  });

  const app=createApp({pool:db.pool,authenticate:async authorization=>{
   if(authorization!=='Bearer member-without-business-grants')throw new ApiError('UNAUTHENTICATED',401,'Authentication required');
   return {...tenantAWriter,grants:[]};
  }});
  try{
   assert.equal((await app.inject('/v1/tenant/entitlements')).statusCode,401,'The catalog still requires an authenticated workspace member.');
   const response=await app.inject({url:'/v1/tenant/entitlements',headers:{authorization:'Bearer member-without-business-grants'}});
   assert.equal(response.statusCode,200);
   const snapshot=response.json();
   assert.equal(snapshot.tenantId,tenantAWriter.tenantId);
   assert.equal(snapshot.configuration,'configured');
   assert.equal(snapshot.enforcement,'configured_features_only');
   assert.equal(snapshot.permissionModel,'user_permissions_and_scope_remain_authoritative');
   assert.ok(snapshot.routeFeatures.some((route:any)=>route.code==='ai.takeoff'&&route.workflows.includes('Takeoffs, extraction and measurement processing')));
   assert.equal(snapshot.features.length,tenantFeatureCatalog.length);
   const state=Object.fromEntries(snapshot.features.map((row:any)=>[row.code,row.state]));
   assert.equal(state['core.roofing'],'enabled');
   assert.equal(state['core.accounting'],'disabled');
   assert.equal(state['service.lifecycle'],'scheduled');
   assert.equal(state['ai.takeoff'],'expired');
   assert.equal(state['tenant.export'],'not_configured');

   await withScope(db.pool,tenantAWriter,client=>requireTenantFeature(client,tenantAWriter,'core.roofing'));
   await assert.rejects(withScope(db.pool,tenantAWriter,client=>requireTenantFeature(client,tenantAWriter,'core.accounting')),{code:'FEATURE_NOT_ENTITLED'});
   await assert.rejects(withScope(db.pool,tenantAWriter,client=>requireTenantFeature(client,tenantAWriter,'service.lifecycle')),{code:'FEATURE_NOT_ENTITLED'});
   await assert.rejects(withScope(db.pool,tenantAWriter,client=>requireTenantFeature(client,tenantAWriter,'ai.takeoff')),{code:'FEATURE_NOT_ENTITLED'});
   await assert.rejects(withScope(db.pool,tenantAWriter,client=>requireTenantFeature(client,tenantAWriter,'unknown.module')),{code:'FEATURE_NOT_ENTITLED'});
   assert.throws(()=>requireGrant({...tenantAWriter,grants:[]},'jobs:read'),{code:'FORBIDDEN'},
     'An enabled feature does not grant a user permission or branch access.');

   const other=await withScope(db.pool,tenantBWriter,client=>tenantEntitlementSnapshot(client,tenantBWriter));
   assert.equal(other.configuration,'not_configured');
   assert.ok(other.features.every(feature=>feature.state==='not_configured'));
   await assert.rejects(withScope(db.pool,tenantAWriter,client=>client.query("UPDATE roof_ops.tenant_feature_entitlement SET state='disabled' WHERE feature_code='core.roofing'")),/permission denied/i);
   await assert.rejects(withScope(db.pool,tenantAWriter,client=>client.query('DELETE FROM roof_ops.tenant_feature_entitlement_event')),/permission denied/i);
   await assert.rejects(withScope(db.pool,tenantAWriter,client=>client.query(`INSERT INTO roof_ops.tenant_feature_entitlement_event
     (id,tenant_id,feature_code,revision,state,effective_at,operator_id,reason,request_id)
     VALUES($1,$2,'core.roofing',2,'disabled',clock_timestamp(),'runtime','Must be denied',$3)`,[randomUUID(),tenantAWriter.tenantId,randomUUID()])),/permission denied/i);
   await withScope(db.owner,tenantAWriter,async client=>{
    await client.query('SAVEPOINT entitlement_event_immutability');
    const id=randomUUID();
    await client.query(`INSERT INTO roof_ops.tenant_feature_entitlement_event
      (id,tenant_id,feature_code,revision,state,effective_at,operator_id,reason,request_id)
      VALUES($1,$2,'core.roofing',99,'enabled',clock_timestamp(),'synthetic-owner','Immutability check',$3)`,
      [id,tenantAWriter.tenantId,randomUUID()]);
    await assert.rejects(client.query('UPDATE roof_ops.tenant_feature_entitlement_event SET reason=\'changed\' WHERE id=$1',[id]),/immutable/i);
    await client.query('ROLLBACK TO SAVEPOINT entitlement_event_immutability');
    await client.query('RELEASE SAVEPOINT entitlement_event_immutability');
   });
  }finally{await app.close();}
 }finally{await db.close();}
});

test('tenant entitlement endpoint returns an empty catalog instead of another tenant configuration',async()=>{
 const db=await setupDatabase();
 try{
  const app=createApp({pool:db.pool,authenticate:async()=>tenantBWriter});
  try{
   const response=await app.inject({url:'/v1/tenant/entitlements',headers:{authorization:'Bearer tenant-b'}});
   assert.equal(response.statusCode,200);
   const body=response.json();
   assert.equal(body.tenantId,tenantBWriter.tenantId);
   assert.equal(body.configuration,'not_configured');
   assert.equal(body.features.length,tenantFeatureCatalog.length);
   assert.ok(body.features.every((feature:any)=>feature.state==='not_configured'));
  }finally{await app.close();}
 }finally{await db.close();}
});
