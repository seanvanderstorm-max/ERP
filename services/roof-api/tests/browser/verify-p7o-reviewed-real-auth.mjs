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

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_p7o_synthetic'||databaseEnvironment().testName!=='roof_phase2a_test')throw Error('Explicit isolated P7O test database required');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const root=path.resolve('../..'),origin='http://127.0.0.1:8820',db=await setupDatabase(),issuer=await testIssuer();let app,browser;
try{
 let ctx;
 for(const subject of ['test-user-a','test-user-b']){const m=await provisionMembership(db.owner,{issuer:issuer.url,subject,tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId],grants:[...operatingGrants],operator:'synthetic-p7o-browser',reason:'Isolated atomic job import verification'});if(!ctx)ctx={...tenantAWriter,subject:m.id,branchIds:[branchAId],grants:[...operatingGrants]};}
 const fileSha256='a'.repeat(64),customer=await bulkImportMapped(db.pool,ctx,{kind:'customers',fileSha256,chunkIndex:0,rows:[{sourceId:' 001 ',record:{displayName:'P7O synthetic customer'}}]});
 const property=await bulkImportMapped(db.pool,ctx,{kind:'properties',fileSha256,chunkIndex:0,rows:[{sourceId:' 020 ',record:{customerId:customer.mappings[0].destinationId,addressLine1:'10 P7O Test',city:'Austin',stateCode:'TX',postalCode:'00123'}}]});
 const crosswalk=(kind,mappings)=>({format:'roofus-source-crosswalk-v1',kind,fileSha256,tenantId:ctx.tenantId,entityId:ctx.entityId,mappings});
 const input={name:'jobs.csv',mimeType:'text/csv',buffer:Buffer.from(`sourceId,branchId,customerId,propertyId,number,name\r\n 030 ,${branchAId}, 001 , 020 ,P7O-1,P7O synthetic roof\r\n`)};
 const customerFile={name:'customers.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(crosswalk('customers',customer.mappings)))};
 const propertyFile={name:'properties.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(crosswalk('properties',property.mappings)))};
 app=createApp({pool:db.pool,identity:await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'})});
 await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8820});
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const errors=[],writes=[];async function pageFor(subject){issuer.control.subject=subject;const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(new URL(r.url()).pathname==='/v1/bulk/import-reviewed-jobs')writes.push(r);});await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Import & export',exact:true}).click();return page;}
 async function run(page){const panel=page.getByRole('region',{name:'Import draft jobs using crosswalks'});await panel.getByLabel('Choose job CSV for crosswalk import').setInputFiles(input);await panel.getByLabel('Choose customer crosswalk JSON for job import').setInputFiles(customerFile);await panel.getByLabel('Choose property crosswalk JSON for job import').setInputFiles(propertyFile);await panel.getByRole('button',{name:'Review draft job import'}).click();await panel.getByText('Checked 1 job rows',{exact:false}).waitFor();const before=writes.length;assert.equal(await panel.getByRole('button',{name:'Save reviewed draft jobs'}).isDisabled(),true);assert.equal(writes.length,before);await panel.getByRole('checkbox',{name:'I reviewed these links and understand new draft jobs will be created.'}).check();const pending=page.waitForResponse(r=>new URL(r.url()).pathname==='/v1/bulk/import-reviewed-jobs'&&r.request().method()==='POST');await panel.getByRole('button',{name:'Save reviewed draft jobs'}).click();const response=await pending;assert.equal(response.status(),200);const result=await response.json();await panel.getByText('Job import complete:',{exact:false}).waitFor();const download=page.waitForEvent('download');await panel.getByRole('button',{name:'Download job crosswalk JSON'}).click();const stream=await (await download).createReadStream(),parts=[];for await(const part of stream)parts.push(part);const output=JSON.parse(Buffer.concat(parts).toString('utf8'));assert.deepEqual(output.mappings,result.mappings);assert.equal(output.mappings[0].sourceId,' 030 ');return result;}
 const anon=await browser.newPage();assert.equal((await anon.request.post(origin+'/v1/bulk/import-reviewed-jobs',{data:{}})).status(),401);await anon.close();
 const first=await run(await pageFor('test-user-a'));assert.equal(first.replayed,false);assert.equal(first.accepted,1);const second=await run(await pageFor('test-user-b'));assert.equal(second.replayed,true);assert.deepEqual(second.mappings,first.mappings);
 const data=await withScope(db.owner,tenantAWriter,async c=>(await c.query('SELECT state,branch_id FROM roof_ops.job WHERE tenant_id=$1 AND entity_id=$2',[ctx.tenantId,ctx.entityId])).rows);assert.equal(data.length,1);assert.equal(data[0].state,'draft');assert.equal(data[0].branch_id,branchAId);assert.deepEqual(errors,[]);
 console.log('PASS signed-in atomic draft-job import, explicit confirmation, exact crosswalk, cross-member replay and anonymous denial');
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();}
