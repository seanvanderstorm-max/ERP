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
import {withScope} from '../../dist/src/db/scope.js';

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_p7k_synthetic'||databaseEnvironment().testName!=='roof_phase2a_test')throw Error('Explicit isolated P7K test database required');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const root=path.resolve('../..'),origin='http://127.0.0.1:8820',db=await setupDatabase(),issuer=await testIssuer();let app,browser;
try{
 for(const subject of ['test-user-a','test-user-b'])await provisionMembership(db.owner,{issuer:issuer.url,subject,tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId],grants:[...operatingGrants],operator:'synthetic-p7k-browser',reason:'Isolated mapped-import verification'});
 app=createApp({pool:db.pool,identity:await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'})});
 await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8820});
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const errors=[],file={name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from('sourceId,displayName\r\n 001 ,P7K synthetic one\r\n002,P7K synthetic two\r\n')};
 async function pageFor(subject){issuer.control.subject=subject;const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true}),page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();return page;}
 async function run(page){
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Import & export',exact:true}).click();
  await page.getByLabel('Choose CSV file').setInputFiles(file);await page.getByText('Basic format checks passed for 2 rows.',{exact:false}).waitFor();
  await page.getByRole('checkbox',{name:'Save a source-to-RoofUs ID crosswalk for this import'}).check();
  await page.getByRole('checkbox',{name:'I reviewed the column choices and understand that new records will be created.'}).check();
  const pending=page.waitForResponse(r=>new URL(r.url()).pathname==='/v1/bulk/import-mapped'&&r.request().method()==='POST');
  await page.getByRole('button',{name:'Import reviewed records',exact:true}).click();const response=await pending;assert.equal(response.status(),200);const result=await response.json();
  await page.getByText('Import complete. Refresh the workspace to see the current records.',{exact:true}).waitFor();
  const download=page.waitForEvent('download');await page.getByRole('button',{name:'Download exact source crosswalk JSON'}).click();const stream=await (await download).createReadStream(),parts=[];for await(const chunk of stream)parts.push(chunk);
  const crosswalk=JSON.parse(Buffer.concat(parts).toString('utf8'));assert.deepEqual(crosswalk.mappings,result.mappings);assert.deepEqual(crosswalk.mappings.map(x=>x.sourceId),[' 001 ','002']);return result;
 }
 const anon=await browser.newPage();assert.equal((await anon.request.post(origin+'/v1/bulk/import-mapped',{data:{}})).status(),401);await anon.close();
 const first=await pageFor('test-user-a'),created=await run(first);assert.equal(created.replayed,false);assert.equal(created.accepted,2);
 const second=await pageFor('test-user-b'),replayed=await run(second);assert.equal(replayed.replayed,true);assert.deepEqual(replayed.mappings,created.mappings);
 const count=await withScope(db.owner,tenantAWriter,async c=>Number((await c.query("SELECT count(*) FROM roof_ops.customer WHERE display_name IN ('P7K synthetic one','P7K synthetic two')")).rows[0].count));assert.equal(count,2);assert.deepEqual(errors,[]);
 console.log('PASS real-auth mapped import, exact IDs, private crosswalk download, cross-member replay and anonymous denial');
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();}
