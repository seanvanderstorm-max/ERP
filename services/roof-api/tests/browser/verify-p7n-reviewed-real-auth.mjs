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

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_p7n_synthetic'||databaseEnvironment().testName!=='roof_phase2a_test')throw Error('Explicit isolated P7N test database required');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const root=path.resolve('../..'),origin='http://127.0.0.1:8820',db=await setupDatabase(),issuer=await testIssuer();let app,browser;
try{
 let ctx;
 for(const subject of ['test-user-a','test-user-b']){const m=await provisionMembership(db.owner,{issuer:issuer.url,subject,tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId],grants:[...operatingGrants],operator:'synthetic-p7n-browser',reason:'Isolated atomic property import verification'});if(!ctx)ctx={...tenantAWriter,subject:m.id,branchIds:[branchAId],grants:[...operatingGrants]};}
 const fileSha256='a'.repeat(64),customer=await bulkImportMapped(db.pool,ctx,{kind:'customers',fileSha256,chunkIndex:0,rows:[{sourceId:' 001 ',record:{displayName:'P7N synthetic customer'}}]});
 const crosswalk={format:'roofus-source-crosswalk-v1',kind:'customers',fileSha256,tenantId:ctx.tenantId,entityId:ctx.entityId,mappings:customer.mappings};
 const input={name:'properties.csv',mimeType:'text/csv',buffer:Buffer.from('sourceId,customerId,addressLine1,city,stateCode,postalCode\r\n 010 , 001 ,10 P7N Test,Austin,TX,00123\r\n')};
 const cross={name:'customers.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(crosswalk))};
 app=createApp({pool:db.pool,identity:await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'})});
 await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8820});
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const errors=[],writes=[];async function pageFor(subject){issuer.control.subject=subject;const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(new URL(r.url()).pathname==='/v1/bulk/import-reviewed-properties')writes.push(r);});await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Import & export',exact:true}).click();return page;}
 async function run(page){const panel=page.getByRole('region',{name:'Import properties using customer crosswalk'});await panel.getByLabel('Choose property CSV for crosswalk import').setInputFiles(input);await panel.getByLabel('Choose customer crosswalk JSON for property import').setInputFiles(cross);await panel.getByRole('button',{name:'Review property import'}).click();await panel.getByText('Checked 1 property rows',{exact:false}).waitFor();const before=writes.length;assert.equal(await panel.getByRole('button',{name:'Save reviewed properties'}).isDisabled(),true);assert.equal(writes.length,before);await panel.getByRole('checkbox',{name:'I reviewed these links and understand new property records will be created.'}).check();const pending=page.waitForResponse(r=>new URL(r.url()).pathname==='/v1/bulk/import-reviewed-properties'&&r.request().method()==='POST');await panel.getByRole('button',{name:'Save reviewed properties'}).click();const response=await pending;assert.equal(response.status(),200);const result=await response.json();await panel.getByText('Property import complete:',{exact:false}).waitFor();const download=page.waitForEvent('download');await panel.getByRole('button',{name:'Download property crosswalk JSON'}).click();const stream=await (await download).createReadStream(),parts=[];for await(const part of stream)parts.push(part);const output=JSON.parse(Buffer.concat(parts).toString('utf8'));assert.deepEqual(output.mappings,result.mappings);assert.equal(output.mappings[0].sourceId,' 010 ');return result;}
 const anon=await browser.newPage();assert.equal((await anon.request.post(origin+'/v1/bulk/import-reviewed-properties',{data:{}})).status(),401);await anon.close();
 const first=await run(await pageFor('test-user-a'));assert.equal(first.replayed,false);assert.equal(first.accepted,1);const second=await run(await pageFor('test-user-b'));assert.equal(second.replayed,true);assert.deepEqual(second.mappings,first.mappings);
 const count=await withScope(db.owner,tenantAWriter,async c=>(await c.query('SELECT count(*)::int AS n FROM roof_ops.property WHERE tenant_id=$1 AND entity_id=$2',[ctx.tenantId,ctx.entityId])).rows[0].n);assert.equal(count,1);assert.deepEqual(errors,[]);
 console.log('PASS signed-in atomic property import, explicit confirmation, exact crosswalk, cross-member replay and anonymous denial');
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();}
