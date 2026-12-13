import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter} from './helpers/principals.js';
import {createApp} from '../src/http/app.js';
import {withScope} from '../src/db/scope.js';
import {tenantFeatureForRoute,tenantFeaturesForRoute} from '../src/tenant-entitlements/route-map.js';

test('explicit tenant entitlements gate mapped workflows without replacing user permissions',async()=>{
 const db=await setupDatabase(),tenantId=randomUUID(),context={...tenantAWriter,tenantId,entityId:randomUUID(),branchIds:[randomUUID()],requestId:randomUUID()};
 const insert=async(feature:string,state:'enabled'|'disabled',effectiveAt:Date,expiresAt:Date|null=null)=>withScope(db.owner,context,client=>client.query(`INSERT INTO roof_ops.tenant_feature_entitlement
   (tenant_id,feature_code,state,revision,effective_at,expires_at,operator_id,reason,request_id)
   VALUES($1,$2,$3,1,$4,$5,'synthetic-route-enforcement','Synthetic route gate test',$6)
   ON CONFLICT(tenant_id,feature_code) DO UPDATE SET state=EXCLUDED.state,revision=roof_ops.tenant_feature_entitlement.revision+1,
     effective_at=EXCLUDED.effective_at,expires_at=EXCLUDED.expires_at,request_id=EXCLUDED.request_id`,
   [tenantId,feature,state,effectiveAt,expiresAt,randomUUID()]));
 let app:ReturnType<typeof createApp>|undefined;
 try{
  await withScope(db.owner,context,client=>client.query('INSERT INTO roof_ops.tenant(id,slug) VALUES($1,$2)',[tenantId,'p11l-routes-'+tenantId]));
  app=createApp({pool:db.pool,authenticate:async authorization=>{
   if(authorization==='Bearer denied-user')return {...context,grants:[]};
   if(authorization!=='Bearer route-test')throw Object.assign(new Error('Authentication required'),{code:'UNAUTHENTICATED'});
   return {...context,grants:[...context.grants,'takeoffs:read','documents:read']};
  }});
  const get=(url:string,authorization='Bearer route-test')=>app!.inject({url,headers:{authorization}});
  const post=(url:string,authorization='Bearer route-test')=>app!.inject({method:'POST',url,payload:{},headers:{authorization}});
  const inventoryRoutes=[
   `/v1/branches/${context.branchIds[0]}/stock-counts?cutoff=2026-12-05`,
   `/v1/branches/${context.branchIds[0]}/inventory-operations`,
   `/v1/jobs/${randomUUID()}/inventory-cost-intake`
  ];
  const accountingRoutes=['/v1/payables','/v1/cash-preparation','/v1/accounting-handoff'];
  const commercialContractId=randomUUID(),commercialJobId=randomUUID();
  const commercialRoutes=[
   `/v1/contracts/${commercialContractId}/commercial-schedule`,
   `/v1/contracts/${commercialContractId}/commercial-progress`,
   `/v1/jobs/${commercialJobId}/wip-workpaper/positions/2026-12-05`
  ];
  const serviceJobId=randomUUID(),serviceTicketId=randomUUID();
  const serviceRoutes=[
   `/v1/jobs/${serviceJobId}/service-tickets`,
   `/v1/jobs/${serviceJobId}/service-tickets/${serviceTicketId}/commercial/position/sources`,
   `/v1/jobs/${serviceJobId}/roof-sections`,
   '/v1/service-dispatch','/v1/service-dispatch/metrics','/v1/service-commercial-queue',
   '/v1/roof-programs/warranty/work','/v1/roof-programs/agreements/work','/v1/roof-maintenance-obligations'
  ];
  const integrationRoutes=['/v1/bulk/review-relationships','/v1/bulk/review-receipt-overlaps','/v1/bulk/import',
   '/v1/bulk/import-mapped','/v1/bulk/import-reviewed-properties','/v1/bulk/import-reviewed-jobs',
   '/v1/bulk/import-planned-properties','/v1/bulk/import-planned-jobs'];
  const tenantExportRoute='/v1/bulk/export?kind=customers&limit=1';
  const tenantAuditRoute='/v1/tenant/export-audit?limit=1';
  assert.equal(tenantFeatureForRoute('/v1/operating-records/jobs'),'core.roofing');
  assert.equal(tenantFeatureForRoute('/v1/takeoffs/:id/versions'),'ai.takeoff');
  assert.equal(tenantFeatureForRoute('/v1/branches/:branchId/stock-counts/:stockId/revisions/:revision'),'operations.inventory');
  assert.equal(tenantFeatureForRoute('/v1/branches/:branchId/inventory-operations/reconciliations/:recordId/reproduce'),'operations.inventory');
  assert.equal(tenantFeatureForRoute('/v1/jobs/:jobId/inventory-cost-intake'),'operations.inventory');
  assert.equal(tenantFeatureForRoute('/v1/payables/:id/versions'),'core.accounting');
  assert.equal(tenantFeatureForRoute('/v1/contracts/:id/commercial-progress/history'),'commercial.progress_billing');
  assert.equal(tenantFeatureForRoute('/v1/jobs/:jobId/service-tickets/:ticketId/history'),'service.lifecycle');
  assert.equal(tenantFeatureForRoute('/v1/jobs/:jobId/roof-sections/:sectionId/service-review'),'service.lifecycle');
  assert.equal(tenantFeatureForRoute('/v1/service-dispatch/metrics'),'service.lifecycle');
  assert.equal(tenantFeatureForRoute('/v1/roof-programs/warranty/work'),'service.lifecycle');
  assert.equal(tenantFeatureForRoute('/v1/roof-maintenance-obligations'),'service.lifecycle');
  assert.equal(tenantFeatureForRoute('/v1/bulk/import-reviewed-jobs'),'integrations.api');
  assert.equal(tenantFeatureForRoute('/v1/bulk/review-receipt-overlaps'),'integrations.api');
  assert.equal(tenantFeatureForRoute('/v1/bulk/export'),'tenant.export');
  assert.deepEqual(tenantFeaturesForRoute('/v1/bulk/export'),['tenant.export']);
  assert.equal(tenantFeatureForRoute('/v1/tenant/export-audit'),'tenant.audit');
  assert.deepEqual(tenantFeaturesForRoute('/v1/tenant/export-audit'),['tenant.audit']);
  assert.equal(tenantFeatureForRoute('/v1/tenant/export-audit-extra'),undefined,'A neighboring route must not inherit audit access accidentally.');
  assert.equal(tenantFeatureForRoute('/v1/bulk/export-extra'),undefined,'A neighboring route must not inherit tenant-export access accidentally.');
  assert.equal(tenantFeatureForRoute('/v1/bulk/import-future'),undefined,'Unlisted bulk endpoints must not inherit integration access accidentally.');
  assert.deepEqual(tenantFeaturesForRoute('/v1/contracts/:id/commercial-schedule'),['core.roofing','commercial.progress_billing'],
   'Commercial contract routes must require both the base roofing and commercial entitlements.');
  assert.deepEqual(tenantFeaturesForRoute('/v1/jobs/:jobId/inventory-cost-intake'),['core.roofing','operations.inventory'],
   'Inventory job-cost intake must require both the roofing job workspace and inventory entitlements.');
  assert.deepEqual(tenantFeaturesForRoute('/v1/jobs/:jobId/wip-workpaper/positions/:cutoff'),['core.roofing','commercial.progress_billing']);
  assert.deepEqual(tenantFeaturesForRoute('/v1/jobs/:jobId/service-tickets/:ticketId/commercial/position/sources/:sourceId'),['core.roofing','service.lifecycle']);
  assert.deepEqual(tenantFeaturesForRoute('/v1/jobs/:jobId/roof-sections/:sectionId/history'),['core.roofing','service.lifecycle']);
  assert.equal(tenantFeatureForRoute('/v1/service-dispatch-extra'),undefined,'A neighboring route must not inherit service access accidentally.');
  assert.equal(tenantFeatureForRoute('/v1/bulk-import'),undefined,'A neighboring route must not inherit integration access accidentally.');
  assert.equal(tenantFeatureForRoute('/v1/branches/:branchId/inventory-operations-extra'),undefined,'A neighboring route must not inherit inventory access accidentally.');
  assert.equal(tenantFeatureForRoute('/v1/tenant/entitlements'),undefined,'The feature catalog must remain accessible when a workflow is gated.');
  assert.equal((await get('/v1/operating-records/jobs')).statusCode,200,'Unconfigured core workflows keep their existing permission behavior.');
  assert.equal((await get('/v1/takeoffs')).statusCode,200,'An unconfigured takeoff feature does not change current access behavior.');
  assert.notEqual((await get(tenantExportRoute)).json().error,'FEATURE_NOT_ENTITLED','An unconfigured tenant-export feature keeps its existing permission behavior.');
  assert.notEqual((await get(tenantAuditRoute)).json().error,'FEATURE_NOT_ENTITLED','An unconfigured tenant-audit feature keeps its existing permission behavior.');
  for(const route of inventoryRoutes){
   const response=await get(route);
   assert.notEqual(response.json().error,'FEATURE_NOT_ENTITLED',`Unconfigured inventory route ${route} must retain its existing authorization behavior.`);
  }
  for(const route of [...accountingRoutes,...commercialRoutes,...serviceRoutes]){
   const response=await get(route);
   assert.notEqual(response.json().error,'FEATURE_NOT_ENTITLED',`Unconfigured financial route ${route} must retain its prior authorization behavior.`);
  }
  for(const route of integrationRoutes){
   const response=await post(route);
   assert.notEqual(response.json().error,'FEATURE_NOT_ENTITLED',`Unconfigured integration route ${route} must retain its current behavior.`);
  }

  await insert('ai.takeoff','disabled',new Date(Date.now()-60_000));
  const disabled=await get('/v1/takeoffs');
  assert.equal(disabled.statusCode,403);assert.equal(disabled.json().error,'FEATURE_NOT_ENTITLED');
  await insert('ai.takeoff','enabled',new Date(Date.now()-60_000));
  assert.equal((await get('/v1/takeoffs')).statusCode,200,'An enabled mapped feature allows the route to continue to ordinary user checks.');
  await insert('ai.takeoff','enabled',new Date(Date.now()+60_000));
  assert.equal((await get('/v1/takeoffs')).json().error,'FEATURE_NOT_ENTITLED','A future-effective assignment is not active early.');
  await insert('ai.takeoff','enabled',new Date(Date.now()-120_000),new Date(Date.now()-60_000));
  assert.equal((await get('/v1/takeoffs')).json().error,'FEATURE_NOT_ENTITLED','An expired assignment cannot authorize access.');

  await insert('core.roofing','disabled',new Date(Date.now()-60_000));
  assert.equal((await get('/v1/operating-records/jobs')).json().error,'FEATURE_NOT_ENTITLED');
  await insert('core.roofing','enabled',new Date(Date.now()-60_000));
  const deniedUser=await get('/v1/operating-records/jobs','Bearer denied-user');
  assert.equal(deniedUser.statusCode,403);assert.equal(deniedUser.json().error,'FORBIDDEN',
   'An enabled tenant feature must not grant a member missing job permissions.');

  await insert('operations.inventory','disabled',new Date(Date.now()-60_000));
  for(const route of inventoryRoutes){
   const response=await get(route);
   assert.equal(response.statusCode,403,`Disabled inventory feature should deny ${route}.`);
   assert.equal(response.json().error,'FEATURE_NOT_ENTITLED',`Disabled inventory feature should deny ${route} before its handler.`);
  }

  await insert('core.accounting','disabled',new Date(Date.now()-60_000));
  for(const route of accountingRoutes){
   const response=await get(route);
   assert.equal(response.statusCode,403,`Disabled accounting feature should deny ${route}.`);
   assert.equal(response.json().error,'FEATURE_NOT_ENTITLED');
  }
  await insert('core.accounting','enabled',new Date(Date.now()-60_000));
  for(const route of accountingRoutes){
   const response=await get(route);
   assert.notEqual(response.json().error,'FEATURE_NOT_ENTITLED',`Enabled accounting feature should continue for ${route}.`);
  }

  await insert('commercial.progress_billing','disabled',new Date(Date.now()-60_000));
  for(const route of commercialRoutes){
   const response=await get(route);
   assert.equal(response.statusCode,403,`Disabled commercial feature should deny ${route}.`);
   assert.equal(response.json().error,'FEATURE_NOT_ENTITLED');
  }
  await insert('commercial.progress_billing','enabled',new Date(Date.now()-60_000));
  for(const route of commercialRoutes){
   const response=await get(route);
   assert.notEqual(response.json().error,'FEATURE_NOT_ENTITLED',`Enabled commercial feature should continue for ${route}.`);
  }
  await insert('service.lifecycle','disabled',new Date(Date.now()-60_000));
  for(const route of serviceRoutes){
   const response=await get(route);
   assert.equal(response.statusCode,403,`Disabled service feature should deny ${route}.`);
   assert.equal(response.json().error,'FEATURE_NOT_ENTITLED',`Disabled service feature should deny ${route} before its handler.`);
  }
  await insert('service.lifecycle','enabled',new Date(Date.now()-60_000));
  for(const route of serviceRoutes){
   const response=await get(route);
   assert.notEqual(response.json().error,'FEATURE_NOT_ENTITLED',`Enabled service feature should continue for ${route}.`);
  }
  await insert('integrations.api','disabled',new Date(Date.now()-60_000));
  for(const route of integrationRoutes){
   const response=await post(route);
   assert.equal(response.statusCode,403,`Disabled integrations feature should deny ${route}.`);
   assert.equal(response.json().error,'FEATURE_NOT_ENTITLED',`Disabled integrations feature should deny ${route} before its handler.`);
  }
  await insert('integrations.api','enabled',new Date(Date.now()-60_000));
  for(const route of integrationRoutes){
   const response=await post(route);
   assert.notEqual(response.json().error,'FEATURE_NOT_ENTITLED',`Enabled integrations feature should continue to ordinary request checks for ${route}.`);
  }
  await insert('tenant.export','disabled',new Date(Date.now()-60_000));
  const disabledTenantExport=await get(tenantExportRoute);
  assert.equal(disabledTenantExport.statusCode,403);assert.equal(disabledTenantExport.json().error,'FEATURE_NOT_ENTITLED',
   'A disabled tenant-export assignment denies the record export before its handler.');
  await insert('tenant.export','enabled',new Date(Date.now()-60_000));
  assert.notEqual((await get(tenantExportRoute)).json().error,'FEATURE_NOT_ENTITLED',
   'An enabled tenant-export assignment continues to current member-permission and branch checks.');
  await insert('tenant.audit','disabled',new Date(Date.now()-60_000));
  const disabledTenantAudit=await get(tenantAuditRoute);
  assert.equal(disabledTenantAudit.statusCode,403);assert.equal(disabledTenantAudit.json().error,'FEATURE_NOT_ENTITLED',
   'A disabled tenant-audit assignment denies the history route before its handler.');
  await insert('tenant.audit','enabled',new Date(Date.now()-60_000));
  assert.notEqual((await get(tenantAuditRoute)).json().error,'FEATURE_NOT_ENTITLED',
   'An enabled tenant-audit feature continues to current member and branch checks.');
  const deniedExportUser=await get(tenantExportRoute,'Bearer denied-user');
  assert.equal(deniedExportUser.statusCode,403);assert.equal(deniedExportUser.json().error,'FORBIDDEN',
   'Tenant export entitlement must not replace customer read permission.');
  await insert('core.roofing','disabled',new Date(Date.now()-60_000));
  const deniedWithoutBase=await get(commercialRoutes[0]!);
  assert.equal(deniedWithoutBase.statusCode,403);assert.equal(deniedWithoutBase.json().error,'FEATURE_NOT_ENTITLED',
   'An enabled commercial entitlement cannot replace the disabled base roofing entitlement.');
  await insert('core.roofing','enabled',new Date(Date.now()-60_000));
  await insert('operations.inventory','enabled',new Date(Date.now()-60_000));
  const enabledInventorySnapshot=await get('/v1/tenant/entitlements');
  assert.equal(enabledInventorySnapshot.json().features.find((feature:{code:string})=>feature.code==='core.roofing')?.state,'enabled');
  assert.equal(enabledInventorySnapshot.json().features.find((feature:{code:string})=>feature.code==='operations.inventory')?.state,'enabled');
  for(const route of inventoryRoutes){
   const response=await get(route);
   assert.notEqual(response.json().error,'FEATURE_NOT_ENTITLED',`Enabled inventory feature should continue through ordinary authorization for ${route}: ${JSON.stringify(response.json())}`);
  }

  const snapshot=await get('/v1/tenant/entitlements');
  assert.equal(snapshot.statusCode,200);assert.equal(snapshot.json().enforcement,'configured_features_only');
  assert.equal(snapshot.json().configuration,'configured');
  assert.ok(snapshot.json().routeFeatures.find((feature:{code:string;workflows:string[]})=>feature.code==='operations.inventory')?.workflows
   .some((workflow:string)=>workflow.includes('inventory job-cost intake')));
  assert.ok(snapshot.json().routeFeatures.some((feature:{code:string})=>feature.code==='core.accounting'));
  assert.ok(snapshot.json().routeFeatures.some((feature:{code:string})=>feature.code==='commercial.progress_billing'));
  assert.ok(snapshot.json().routeFeatures.find((feature:{code:string;workflows:string[]})=>feature.code==='service.lifecycle')?.workflows
   .some((workflow:string)=>workflow.includes('warranties')));
  assert.ok(snapshot.json().routeFeatures.find((feature:{code:string;workflows:string[]})=>feature.code==='integrations.api')?.workflows
   .some((workflow:string)=>workflow.includes('bulk')));
  assert.ok(snapshot.json().routeFeatures.find((feature:{code:string;workflows:string[]})=>feature.code==='tenant.export')?.workflows
   .some((workflow:string)=>workflow.toLowerCase().includes('customer, property and job')));
  assert.ok(snapshot.json().routeFeatures.find((feature:{code:string;workflows:string[]})=>feature.code==='tenant.audit')?.workflows
   .some((workflow:string)=>workflow.toLowerCase().includes('export activity')));
 }finally{
  await app?.close();
  await withScope(db.owner,context,async client=>{
   await client.query('DELETE FROM roof_ops.tenant_feature_entitlement WHERE tenant_id=$1',[tenantId]);
   await client.query('DELETE FROM roof_ops.tenant WHERE id=$1',[tenantId]);
  });
  await db.close();
 }
});
