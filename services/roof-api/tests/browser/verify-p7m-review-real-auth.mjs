import assert from 'node:assert/strict';
import path from 'node:path';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {databaseEnvironment} from '../../dist/src/config.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {tenantAWriter,branchAId} from '../../dist/tests/helpers/principals.js';
import {createApp} from '../../dist/src/http/app.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {provisionMembership,operatingGrants} from '../../dist/scripts/provision-identity.js';
import {bulkImportMapped} from '../../dist/src/bulk-import/service.js';
import {withScope} from '../../dist/src/db/scope.js';

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_p7m_synthetic'||databaseEnvironment().testName!=='roof_phase2a_test')throw Error('Explicit isolated P7M test database required');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const root=path.resolve('../..'),origin='http://127.0.0.1:8820',db=await setupDatabase(),issuer=await testIssuer();let app,browser;
try{
 const m=await provisionMembership(db.owner,{issuer:issuer.url,subject:'test-user-a',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId],grants:[...operatingGrants],operator:'synthetic-p7m-browser',reason:'Isolated job-link verification'});
 const ctx={...tenantAWriter,subject:m.id,branchIds:[branchAId],grants:[...operatingGrants]},fileSha256='a'.repeat(64);
 const customers=await bulkImportMapped(db.pool,ctx,{kind:'customers',fileSha256,chunkIndex:0,rows:[{sourceId:' 001 ',record:{displayName:'P7M customer one'}},{sourceId:'002',record:{displayName:'P7M customer two'}}]});
 const properties=await bulkImportMapped(db.pool,ctx,{kind:'properties',fileSha256,chunkIndex:0,rows:[{sourceId:' 099 ',record:{customerId:customers.mappings[0].destinationId,addressLine1:'1 P7M Test',city:'Austin',stateCode:'TX',postalCode:'78701'}}]});
 const crosswalk=(kind,mappings)=>({format:'roofus-source-crosswalk-v1',kind,fileSha256,tenantId:ctx.tenantId,entityId:ctx.entityId,mappings});
 app=createApp({pool:db.pool,identity:await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'})});
 await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8820});
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],requests=[];page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().startsWith(origin+'/v1/'))requests.push({url:r.url(),body:r.postData()??''});});
 await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();
 await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Import & export',exact:true}).click();
 await page.getByLabel('Choose job CSV for relationship review').setInputFiles({name:'jobs.csv',mimeType:'text/csv',buffer:Buffer.from('customerRef,propertyRef,private\r\n 001 , 099 ,P7M source secret\r\n002, 099 ,P7M source secret\r\n')});
 await page.getByLabel('Choose customer crosswalk JSON for job review').setInputFiles({name:'customers.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(crosswalk('customers',customers.mappings)))});
 await page.getByLabel('Choose property crosswalk JSON for job review').setInputFiles({name:'properties.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(crosswalk('properties',properties.mappings)))});
 await page.getByLabel('Original customer ID column for job review').selectOption({label:'customerRef'});await page.getByLabel('Original property ID column for job review').selectOption({label:'propertyRef'});
 await page.getByRole('button',{name:'Review job links',exact:true}).click();await page.getByText('Checked 2 job rows: 1 matched; 1 need attention.',{exact:false}).waitFor();
 assert.equal(requests.some(r=>r.body.includes('P7M source secret')||r.body.includes(' 001 ')||r.body.includes(' 099 ')),false);assert.equal(requests.some(r=>r.url.includes('/v1/bulk/import')),false);
 const count=await withScope(db.owner,tenantAWriter,async c=>(await c.query('SELECT count(*)::int AS jobs FROM roof_ops.job WHERE tenant_id=$1 AND entity_id=$2',[ctx.tenantId,ctx.entityId])).rows[0].jobs);assert.equal(count,0);assert.deepEqual(errors,[]);
 console.log('PASS signed-in scoped job review detects mismatched property, keeps source files local and creates no jobs');
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();}
