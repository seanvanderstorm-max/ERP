import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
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

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_p7i_synthetic'||databaseEnvironment().testName!=='roof_phase2a_test')throw Error('Explicit isolated P7I test database required');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const root=path.resolve('../..'),origin='http://127.0.0.1:8820',report={checks:[],pageErrors:[],previewDatabaseReset:false};
const db=await setupDatabase(),issuer=await testIssuer();let app,browser;
try{
 for(const [subject,grants] of [['test-user-a',operatingGrants],['test-user-b',operatingGrants],['test-restricted',['scope:read','customers:read']]])await provisionMembership(db.owner,{issuer:issuer.url,subject,tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId],grants:[...grants],operator:'synthetic-bulk-browser',reason:'Isolated bulk verification'});
 app=createApp({pool:db.pool,identity:await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'})});
 await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8820});
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const file={name:'synthetic-customers.csv',mimeType:'text/csv',buffer:Buffer.from('displayName\r\nP7I browser customer one\r\nP7I browser customer two\r\n')};
 const data={kind:'customers',fileSha256:'f'.repeat(64),chunkIndex:0,rows:[{displayName:'P7I unauthorized customer'}]};
 async function pageFor(subject){issuer.control.subject=subject;const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>report.pageErrors.push(e.message));await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();return page;}
 async function importFile(page){await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Import & export',exact:true}).click();await page.getByLabel('Choose CSV file',{exact:true}).setInputFiles(file);await page.getByText('Basic format checks passed for 2 rows.',{exact:false}).waitFor();await page.getByText('P7I browser customer one',{exact:true}).waitFor();await page.getByLabel('I reviewed the column choices and understand that new records will be created.').check();const response=page.waitForResponse(r=>new URL(r.url()).pathname==='/v1/bulk/import'&&r.request().method()==='POST');await page.getByRole('button',{name:'Import reviewed records',exact:true}).click();const reply=await response;assert.equal(reply.status(),200);await page.getByText('Import complete. Refresh the workspace to see the current records.',{exact:true}).waitFor();return reply.json();}
 const anonymous=await browser.newPage();assert.equal((await anonymous.request.post(origin+'/v1/bulk/import',{data})).status(),401);await anonymous.close();report.checks.push('Anonymous imports denied');
 const first=await pageFor('test-user-a');assert.equal((await first.request.post(origin+'/v1/bulk/import',{data,headers:{origin}})).status(),403);report.checks.push('Signed-in imports require CSRF protection');
 const created=await importFile(first);assert.equal(created.accepted,2);assert.equal(created.replayed,false);
 const count=()=>withScope(db.owner,tenantAWriter,async c=>Number((await c.query("SELECT count(*) FROM roof_ops.customer WHERE display_name IN ('P7I browser customer one','P7I browser customer two')")).rows[0].count));
 assert.equal(await count(),2);report.checks.push('A reviewed CSV creates two customer records through the real signed-in workspace');
 const second=await pageFor('test-user-b');const replay=await importFile(second);assert.equal(replay.accepted,2);assert.equal(replay.replayed,true);assert.equal(await count(),2);report.checks.push('A second authorized member retrying the same file safely replays without duplicates');
 const restricted=await pageFor('test-restricted');const session=await (await restricted.request.get(origin+'/auth/session')).json();assert.equal((await restricted.request.post(origin+'/v1/bulk/import',{data,headers:{origin,'x-csrf-token':session.csrfToken}})).status(),403);report.checks.push('A read-only member cannot submit imports');
 assert.deepEqual(report.pageErrors,[]);report.passed=true;report.verifiedAt=new Date().toISOString();await fs.writeFile(path.join(root,'docs/rollout/phase7i-real-auth-browser.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();}
