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
if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_p7q_synthetic'||databaseEnvironment().testName!=='roof_phase2a_test')throw Error('Explicit isolated P7Q test database required');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const root=path.resolve('../..'),origin='http://127.0.0.1:8820',db=await setupDatabase(),issuer=await testIssuer();let app,browser;
try{
 let ctx;for(const subject of ['test-user-a','test-user-b']){const m=await provisionMembership(db.owner,{issuer:issuer.url,subject,tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId],grants:[...operatingGrants],operator:'synthetic-p7q-browser',reason:'Isolated planned import verification'});if(!ctx)ctx={...tenantAWriter,subject:m.id,branchIds:[branchAId],grants:[...operatingGrants]};}
 const fileSha256='a'.repeat(64),customer=await bulkImportMapped(db.pool,ctx,{kind:'customers',fileSha256,chunkIndex:0,rows:[{sourceId:' 001 ',record:{displayName:'P7Q synthetic customer'}}]});
 const crosswalk={format:'roofus-source-crosswalk-v1',kind:'customers',fileSha256,tenantId:ctx.tenantId,entityId:ctx.entityId,mappings:customer.mappings};
 const rows=Array.from({length:201},(_,i)=>`id${i}, 001 ,${i+1} P7Q Test,Austin,TX,00123`).join('\r\n');
 const input={name:'properties.csv',mimeType:'text/csv',buffer:Buffer.from('sourceId,customerId,addressLine1,city,stateCode,postalCode\r\n'+rows+'\r\n')},cross={name:'customers.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(crosswalk))};
 app=createApp({pool:db.pool,identity:await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'})});await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8820});
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});const errors=[];
 async function pageFor(subject){issuer.control.subject=subject;const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true});page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Import & export',exact:true}).click();return page;}
 async function run(page){const panel=page.getByRole('region',{name:'Import larger property files'});await panel.getByLabel('Choose property CSV for larger import').setInputFiles(input);await panel.getByLabel('Choose customer crosswalk JSON for larger import').setInputFiles(cross);await panel.getByRole('button',{name:'Review larger property import'}).click();await panel.getByText('Checked 201 rows in 3 batches.',{exact:false}).waitFor();assert.equal(await panel.getByRole('button',{name:'Save larger property import'}).isDisabled(),true);await panel.getByRole('checkbox',{name:'I reviewed these links and understand batches create new property records.'}).check();await panel.getByRole('button',{name:'Save larger property import'}).click();await panel.getByText('Property import complete: 201 rows confirmed.',{exact:true}).waitFor();const pending=page.waitForEvent('download');await panel.getByRole('button',{name:'Download larger property crosswalk JSON'}).click();const stream=await (await pending).createReadStream(),parts=[];for await(const part of stream)parts.push(part);return JSON.parse(Buffer.concat(parts).toString('utf8')).mappings;}
 const anon=await browser.newPage();assert.equal((await anon.request.post(origin+'/v1/bulk/import-planned-properties',{data:{}})).status(),401);await anon.close();const first=await run(await pageFor('test-user-a'));assert.equal(first.length,201);const second=await run(await pageFor('test-user-b'));assert.deepEqual(second,first);
 const count=await withScope(db.owner,tenantAWriter,async c=>(await c.query('SELECT count(*)::int AS n FROM roof_ops.property WHERE tenant_id=$1 AND entity_id=$2',[ctx.tenantId,ctx.entityId])).rows[0].n);assert.equal(count,201);assert.deepEqual(errors,[]);console.log('PASS signed-in planned 201-row import, exact crosswalk and cross-member replay');
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();}
