import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:net';
import path from 'node:path';
import {cp,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {tenantAWriter,branchAId,branchA2Id} from '../../dist/tests/helpers/principals.js';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {provisionMembership,operatingGrants,optionalOperatingGrants} from '../../dist/scripts/provision-identity.js';
import {withScope} from '../../dist/src/db/scope.js';

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_phase2a_synthetic')throw Error('Use the marked synthetic browser database.');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const db=await setupDatabase();
let app,issuer,browser,listener;
const web=await mkdtemp(path.join(tmpdir(),'roofus-tenant-readiness-'));
const phase=process.argv[2]??'P11A';
const progress=message=>console.log(phase+' check: '+message);
try{
  progress('preparing synthetic database');
  issuer=await testIssuer();
  progress('synthetic identity issuer ready');
  listener=createServer();
  await new Promise((resolve,reject)=>listener.once('error',reject).listen(0,'127.0.0.1',resolve));
  const port=listener.address().port,origin='http://127.0.0.1:'+port;
  const identity=await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,
    ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
  await cp(path.resolve('../../dist'),web,{recursive:true});
  app=createApp({pool:db.pool,identity});
  await registerWeb(app,web);
  await new Promise((resolve,reject)=>listener.close(err=>err?reject(err):resolve()));
  listener=null;
  await app.listen({host:'127.0.0.1',port});

  progress('checking healthy readiness');
  assert.equal((await app.inject({method:'GET',url:'/ready'})).statusCode,200,'The complete synthetic tenant schema should be ready.');
  progress('checking fail-closed readiness');
  await db.owner.query('CREATE TABLE roof_ops.p11_browser_scope_probe(tenant_id uuid NOT NULL)');
  assert.deepEqual(await app.inject({method:'GET',url:'/ready'}).then(r=>({status:r.statusCode,body:r.json()})),
    {status:503,body:{status:'not-ready'}},'Readiness must fail closed when an unprotected tenant table appears.');
  await db.owner.query('DROP TABLE roof_ops.p11_browser_scope_probe');
  assert.equal((await app.inject({method:'GET',url:'/ready'})).statusCode,200,'Readiness should recover when the probe is removed.');

  progress('provisioning synthetic signed-in member');
  const subject='tenant-readiness-'+phase;
  const browserMember=await provisionMembership(db.owner,{issuer:issuer.url,subject,tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,
    branchIds:[branchAId,branchA2Id],grants:[...operatingGrants,...optionalOperatingGrants],operator:'tenant-readiness',
    reason:'Synthetic signed-in tenant isolation readiness check'});
  if(phase==='P11Q')await withScope(db.owner,tenantAWriter,client=>client.query(
    "UPDATE roof_ops.identity_member SET grants=ARRAY(SELECT DISTINCT unnest(grants || ARRAY['tenant.audit:hold','tenant.audit:review']::text[])) WHERE id=$1",
    [browserMember.id]));
  if(phase==='P11H'||phase==='P11I'||phase==='P11J'||phase==='P11K'||phase==='P11L'||phase==='P11M'||phase==='P11N'||phase==='P11O'||phase==='P11P'||phase==='P11Q')await withScope(db.owner,tenantAWriter,async client=>{
    await client.query('DELETE FROM roof_ops.tenant_feature_entitlement WHERE tenant_id=$1',[tenantAWriter.tenantId]);
    await client.query(`INSERT INTO roof_ops.tenant_feature_entitlement
      (tenant_id,feature_code,state,revision,effective_at,operator_id,reason,request_id)
      VALUES($1,'core.roofing','enabled',1,clock_timestamp()-interval '1 minute','synthetic-browser','Browser display check',$2)`,
      [tenantAWriter.tenantId,randomUUID()]);
    if(phase==='P11J'||phase==='P11K'||phase==='P11L'||phase==='P11M'||phase==='P11N'||phase==='P11O'||phase==='P11P'||phase==='P11Q')await client.query(`INSERT INTO roof_ops.tenant_feature_entitlement
      (tenant_id,feature_code,state,revision,effective_at,operator_id,reason,request_id)
      VALUES($1,'ai.takeoff','disabled',1,clock_timestamp()-interval '1 minute','synthetic-browser','Browser gate check',$2)`,
      [tenantAWriter.tenantId,randomUUID()]);
    if(phase==='P11K'||phase==='P11L'||phase==='P11M'||phase==='P11N')await client.query(`INSERT INTO roof_ops.tenant_feature_entitlement
      (tenant_id,feature_code,state,revision,effective_at,operator_id,reason,request_id)
      VALUES($1,'operations.inventory','disabled',1,clock_timestamp()-interval '1 minute','synthetic-browser','Inventory route gate check',$2)`,
      [tenantAWriter.tenantId,randomUUID()]);
    if(phase==='P11L')for(const feature of ['core.accounting','commercial.progress_billing'])await client.query(`INSERT INTO roof_ops.tenant_feature_entitlement
      (tenant_id,feature_code,state,revision,effective_at,operator_id,reason,request_id)
      VALUES($1,$2,'disabled',1,clock_timestamp()-interval '1 minute','synthetic-browser','Feature route gate check',$3)`,
      [tenantAWriter.tenantId,feature,randomUUID()]);
    if(phase==='P11M')await client.query(`INSERT INTO roof_ops.tenant_feature_entitlement
      (tenant_id,feature_code,state,revision,effective_at,operator_id,reason,request_id)
      VALUES($1,'service.lifecycle','disabled',1,clock_timestamp()-interval '1 minute','synthetic-browser','Service route gate check',$2)`,
      [tenantAWriter.tenantId,randomUUID()]);
    if(phase==='P11N')await client.query(`INSERT INTO roof_ops.tenant_feature_entitlement
      (tenant_id,feature_code,state,revision,effective_at,operator_id,reason,request_id)
      VALUES($1,'integrations.api','disabled',1,clock_timestamp()-interval '1 minute','synthetic-browser','Integration route gate check',$2)`,
      [tenantAWriter.tenantId,randomUUID()]);
    if(phase==='P11O')await client.query(`INSERT INTO roof_ops.tenant_feature_entitlement
      (tenant_id,feature_code,state,revision,effective_at,operator_id,reason,request_id)
      VALUES($1,'tenant.export','disabled',1,clock_timestamp()-interval '1 minute','synthetic-browser','Tenant export route gate check',$2)`,
      [tenantAWriter.tenantId,randomUUID()]);
    if(phase==='P11P'||phase==='P11Q')await client.query(`INSERT INTO roof_ops.tenant_feature_entitlement
      (tenant_id,feature_code,state,revision,effective_at,operator_id,reason,request_id)
      VALUES($1,'tenant.audit','disabled',1,clock_timestamp()-interval '1 minute','synthetic-browser','Tenant audit route gate check',$2)`,
      [tenantAWriter.tenantId,randomUUID()]);
  });
  issuer.control.subject=subject;
  browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
  progress('opening signed-in workspace');
  const context=await browser.newContext({timezoneId:'America/Chicago'}),page=await context.newPage();
  page.setDefaultTimeout(20000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(origin+'/workspace');
  await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
  await page.getByRole('navigation',{name:'Main navigation',exact:true}).waitFor();
  progress('signed-in navigation confirmed');
  assert.equal(await page.locator('body').innerText().then(text=>text.includes('RoofUs')),true,'Signed-in workspace should show RoofUs.');
  if(phase==='P11H'||phase==='P11I'||phase==='P11J'||phase==='P11K'||phase==='P11L'||phase==='P11M'||phase==='P11N'||phase==='P11O'||phase==='P11P'||phase==='P11Q'){
    const access=await page.request.get(origin+'/v1/tenant/entitlements');
    assert.equal(access.status(),200,'A signed-in member can read the tenant feature catalog.');
    const snapshot=await access.json();
    assert.equal(snapshot.enforcement,phase==='P11J'||phase==='P11K'||phase==='P11L'||phase==='P11M'||phase==='P11N'||phase==='P11O'||phase==='P11P'||phase==='P11Q'?'configured_features_only':'report_only');
    assert.equal(snapshot.permissionModel,'user_permissions_and_scope_remain_authoritative');
    await page.getByRole('navigation',{name:'Administration'}).getByRole('button',{name:'Access & session',exact:true}).click();
    await page.getByRole('heading',{name:'Workspace feature entitlements',exact:true}).waitFor();
    await page.locator('[data-feature="core.roofing"]').getByText('Enabled',{exact:true}).waitFor();
    if(phase==='P11J'||phase==='P11K'||phase==='P11L'||phase==='P11M'||phase==='P11N'||phase==='P11O'||phase==='P11P'||phase==='P11Q'){
      await page.getByText('Features not yet configured keep the current access behavior. Your assigned permissions and branch scope remain required.',{exact:false}).waitFor();
      assert.ok(snapshot.routeFeatures.some(feature=>feature.code==='ai.takeoff'&&feature.workflows.includes('Takeoffs, extraction and measurement processing')));
      const blockedTakeoffs=await page.request.get(origin+'/v1/takeoffs');
      assert.equal(blockedTakeoffs.status(),403,'A disabled feature denies its mapped route after sign-in.');
      assert.equal((await blockedTakeoffs.json()).error,'FEATURE_NOT_ENTITLED');
      assert.equal(snapshot.features.find(feature=>feature.code==='ai.takeoff').state,'disabled');
      if(phase==='P11K'||phase==='P11L'||phase==='P11M'||phase==='P11N'){
        await page.getByText('Inventory feature access covers branch stock counts, inventory operations and inventory job-cost intake.',{exact:true}).waitFor();
        const inventoryRoutes=[
          `/v1/branches/${branchAId}/stock-counts?cutoff=2026-12-05`,
          `/v1/branches/${branchAId}/inventory-operations`,
          `/v1/jobs/${randomUUID()}/inventory-cost-intake`
        ];
        assert.ok(snapshot.routeFeatures.some(feature=>feature.code==='operations.inventory'&&feature.workflows.some(workflow=>workflow.includes('inventory job-cost intake'))));
        for(const route of inventoryRoutes){
          const denied=await page.request.get(origin+route);
          assert.equal(denied.status(),403,`Disabled inventory feature denies ${route}.`);
          assert.equal((await denied.json()).error,'FEATURE_NOT_ENTITLED',`Inventory feature gate covers ${route}.`);
        }
      }
      if(phase==='P11L'){
        await page.getByText('Accounting feature access covers vendor bills, customer billing, cash, bank preparation and financial statements.',{exact:true}).waitFor();
        await page.getByText('Commercial feature access covers schedules of values, progress applications, retainage and WIP controller closeout.',{exact:true}).waitFor();
        assert.ok(snapshot.routeFeatures.some(feature=>feature.code==='core.accounting'&&feature.workflows.some(workflow=>workflow.includes('financial statements'))));
        assert.ok(snapshot.routeFeatures.some(feature=>feature.code==='commercial.progress_billing'&&feature.workflows.some(workflow=>workflow.includes('WIP controller closeout'))));
        for(const route of ['/v1/payables',`/v1/contracts/${randomUUID()}/commercial-schedule`]){
          const denied=await page.request.get(origin+route);
          assert.equal(denied.status(),403,`Explicitly disabled feature denies ${route}.`);
          assert.equal((await denied.json()).error,'FEATURE_NOT_ENTITLED');
        }
      }
      if(phase==='P11M'){
        await page.getByText('Service lifecycle access covers tickets, dispatch, roof sections, warranties, maintenance and agreements.',{exact:true}).waitFor();
        assert.ok(snapshot.routeFeatures.some(feature=>feature.code==='service.lifecycle'&&feature.workflows.some(workflow=>workflow.includes('warranties'))));
        assert.equal(snapshot.features.find(feature=>feature.code==='service.lifecycle').state,'disabled');
        const service=await page.request.get(origin+`/v1/jobs/${randomUUID()}/service-tickets`);
        assert.equal(service.status(),403,'An explicitly disabled service feature denies its job-scoped route.');
        assert.equal((await service.json()).error,'FEATURE_NOT_ENTITLED');
      }
      if(phase==='P11N'){
        await page.getByText('Integration API access covers controlled bulk review and import workflows.',{exact:true}).waitFor();
        assert.ok(snapshot.routeFeatures.some(feature=>feature.code==='integrations.api'&&feature.workflows.some(workflow=>workflow.includes('bulk'))));
        assert.equal(snapshot.features.find(feature=>feature.code==='integrations.api').state,'disabled');
        const session=await page.request.get(origin+'/auth/session');
        assert.equal(session.status(),200,'Signed-in integration checks need the current CSRF session.');
        const {csrfToken}=await session.json();
        for(const route of ['/v1/bulk/review-relationships','/v1/bulk/import-reviewed-jobs']){
          const denied=await page.request.post(origin+route,{data:{},headers:{'x-csrf-token':csrfToken,origin}});
          assert.equal(denied.status(),403,`A disabled integrations feature denies ${route}.`);
          assert.equal((await denied.json()).error,'FEATURE_NOT_ENTITLED');
        }
      }
      if(phase==='P11O'){
        await page.getByText('Tenant export access covers authorized customer, property and job data exports.',{exact:true}).waitFor();
        assert.ok(snapshot.routeFeatures.some(feature=>feature.code==='tenant.export'&&feature.workflows.some(workflow=>workflow.toLowerCase().includes('customer, property and job'))));
        assert.equal(snapshot.features.find(feature=>feature.code==='tenant.export').state,'disabled');
        const denied=await page.request.get(origin+'/v1/bulk/export?kind=customers&limit=1');
        assert.equal(denied.status(),403,'A disabled tenant-export feature denies the export route.');
        assert.equal((await denied.json()).error,'FEATURE_NOT_ENTITLED');
        assert.equal((await page.request.get(origin+'/v1/operating-records/customers?limit=1')).status(),200,
          'Disabling tenant export does not remove ordinary customer workspace access.');
      }
      if(phase==='P11P'){
        await page.getByText('Tenant audit access shows export activity and page checksums without retaining exported records.',{exact:true}).waitFor();
        assert.ok(snapshot.routeFeatures.some(feature=>feature.code==='tenant.audit'&&feature.workflows.some(workflow=>workflow.includes('export activity'))));
        assert.equal(snapshot.features.find(feature=>feature.code==='tenant.audit').state,'disabled');
        const blocked=await page.request.get(origin+'/v1/tenant/export-audit?limit=1');
        assert.equal(blocked.status(),403,'A disabled tenant-audit feature denies the history route.');
        assert.equal((await blocked.json()).error,'FEATURE_NOT_ENTITLED');
        await withScope(db.owner,tenantAWriter,async client=>{
          await client.query("UPDATE roof_ops.tenant_feature_entitlement SET state='enabled',revision=revision+1,request_id=$2 WHERE tenant_id=$1 AND feature_code='tenant.audit'",
            [tenantAWriter.tenantId,randomUUID()]);
          await client.query("INSERT INTO roof_ops.tenant_data_export_audit(tenant_id,entity_id,id,member_id,request_id,record_kind,page_limit,record_count,content_sha256,catalog_sha256,branch_ids) VALUES($1,$2,$3,$4,$5,'customers',50,1,$6,$7,$8)",
            [tenantAWriter.tenantId,tenantAWriter.entityId,randomUUID(),browserMember.id,randomUUID(),'a'.repeat(64),'b'.repeat(64),[branchAId,branchA2Id]]);
        });
        const panel=page.locator('.tenant-entitlements');
        await panel.getByRole('button',{name:'Refresh',exact:true}).click();
        await page.locator('[data-feature="tenant.audit"]').getByText('Enabled',{exact:true}).waitFor();
        await panel.getByRole('button',{name:'Load history',exact:true}).click();
        await page.getByText('customers export · 1 records',{exact:true}).waitFor();
        await page.getByText('Page SHA-256 aaaaaaaaaaaa…',{exact:true}).waitFor();
      }
      if(phase==='P11Q'){
        await page.getByText('Tenant audit access shows export activity and page checksums without retaining exported records.',{exact:true}).waitFor();
        assert.ok(snapshot.routeFeatures.some(feature=>feature.code==='tenant.audit'&&feature.workflows.includes('Two-person export-audit legal holds')));
        const blockedHolds=await page.request.get(origin+'/v1/tenant/export-audit/holds?limit=1');
        assert.equal(blockedHolds.status(),403,'A disabled tenant-audit feature denies legal-hold history.');
        const disabledSession=await page.request.get(origin+'/auth/session');
        const {csrfToken}=await disabledSession.json();
        const blockedCommand=await page.request.post(origin+'/v1/tenant/export-audit/holds',{data:{action:'request',exportId:randomUUID(),reason:'Verify disabled legal hold route'},headers:{'x-csrf-token':csrfToken,origin}});
        assert.equal(blockedCommand.status(),403,'A disabled tenant-audit feature denies legal-hold commands.');
        assert.equal((await blockedCommand.json()).error,'FEATURE_NOT_ENTITLED');
        const syntheticExportId=randomUUID();
        await withScope(db.owner,tenantAWriter,async client=>{
          await client.query("UPDATE roof_ops.tenant_feature_entitlement SET state='enabled',revision=revision+1,request_id=$2 WHERE tenant_id=$1 AND feature_code='tenant.audit'",
            [tenantAWriter.tenantId,randomUUID()]);
          await client.query("INSERT INTO roof_ops.tenant_data_export_audit(tenant_id,entity_id,id,member_id,request_id,record_kind,page_limit,record_count,content_sha256,catalog_sha256,branch_ids) VALUES($1,$2,$3,$4,$5,'jobs',50,1,$6,$7,$8)",
            [tenantAWriter.tenantId,tenantAWriter.entityId,syntheticExportId,browserMember.id,randomUUID(),'c'.repeat(64),'d'.repeat(64),[branchAId]]);
        });
        const panel=page.locator('.tenant-entitlements');
        await panel.getByRole('button',{name:'Refresh',exact:true}).click();
        await page.locator('[data-feature="tenant.audit"]').getByText('Enabled',{exact:true}).waitFor();
        await panel.getByRole('button',{name:'Load history',exact:true}).click();
        await page.getByText('jobs export · 1 records',{exact:true}).waitFor();
        await page.getByRole('button',{name:'Request legal hold',exact:true}).click();
        await page.getByLabel('Reason for request').fill('Preserve this synthetic export for independent review');
        await page.getByRole('button',{name:'Record decision',exact:true}).click();
        await panel.getByRole('button',{name:'Load legal holds',exact:true}).click();
        await page.getByText('Awaiting independent review · jobs export',{exact:true}).waitFor();
        await page.getByText('Preserve this synthetic export for independent review',{exact:true}).waitFor();
      }
    }else await page.getByText('Your assigned permissions and branch scope remain the access controls for current workflows.',{exact:false}).waitFor();
    assert.equal(await page.locator('[data-feature]').count(),10,'The Settings panel should show the complete feature catalog.');
    if(phase==='P11I'||phase==='P11J'||phase==='P11K'||phase==='P11L'||phase==='P11M'||phase==='P11N'||phase==='P11O'||phase==='P11P'||phase==='P11Q'){
      await page.getByText('Changes require signed control requests and approval by a different enrolled operator.',{exact:true}).waitFor();
      assert.equal(await page.getByRole('button').filter({hasText:'Save'}).count(),0,'Workspace members cannot write control-plane entitlement assignments.');
    }
  }
  const ready=await page.request.get(origin+'/ready');
  assert.equal(ready.status(),200,'Live readiness endpoint should be healthy after sign-in.');
  assert.deepEqual(errors,[],'No browser runtime errors should occur.');
  await context.close();
  console.log(phase+' signed-in Chromium tenant isolation readiness passed.');
  console.log('ℹ tests 1');console.log('ℹ pass 1');console.log('ℹ fail 0');
}finally{
  if(browser)await browser.close();
  if(app)await app.close();
  if(listener)await new Promise(resolve=>listener.close(resolve));
  if(issuer)await issuer.close();
  await db.owner.query('DROP TABLE IF EXISTS roof_ops.p11_browser_scope_probe');
  await db.close();
  await rm(web,{recursive:true,force:true});
}
