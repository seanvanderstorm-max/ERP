import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {databaseEnvironment} from '../../dist/src/config.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {inspectionFixture} from '../../dist/tests/helpers/inspection-fixture.js';
import {branchAId} from '../../dist/tests/helpers/principals.js';
import {createApp} from '../../dist/src/http/app.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {provisionMembership,operatingGrants} from '../../dist/scripts/provision-identity.js';
import {withScope} from '../../dist/src/db/scope.js';

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_p7h_synthetic'||databaseEnvironment().testName!=='roof_phase2a_test')throw Error('Explicit isolated P7H test database required');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const root=path.resolve('../..'),origin='http://127.0.0.1:8816',report={checks:[],pageErrors:[],previewDatabaseReset:false};
const db=await setupDatabase(),issuer=await testIssuer(),f=await inspectionFixture(db);let app,browser;
const member=await provisionMembership(db.owner,{issuer:issuer.url,subject:'test-user-a',tenantId:f.ctx.tenantId,entityId:f.ctx.entityId,branchIds:[branchAId],grants:[...operatingGrants],operator:'synthetic-followup-browser',reason:'Isolated follow-up verification'});
try{
 app=createApp({pool:db.pool,identity:await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'})});await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8816});
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});const context=await browser.newContext({viewport:{width:1440,height:1000},timezoneId:'America/Chicago'}),page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>report.pageErrors.push(e.message));
 const today=await page.evaluate(()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;});const before=new Date(Date.parse(today+'T00:00:00Z')-86400000).toISOString().slice(0,10);
 await withScope(db.owner,f.ctx,async c=>{await c.query("UPDATE roof_ops.lead SET title='P7H overdue inquiry',due_date=$2,next_action='Call the homeowner' WHERE id=$1",[f.lead.id,before]);await c.query(`INSERT INTO roof_ops.lead(tenant_id,entity_id,id,branch_id,customer_id,property_id,owner_id,title,source,stage_code,due_date,next_action) SELECT tenant_id,entity_id,gen_random_uuid(),branch_id,customer_id,property_id,owner_id,'P7H today inquiry',source,'new',$2,'Confirm visit' FROM roof_ops.lead WHERE id=$1`,[f.lead.id,today]);});
 assert.equal((await page.request.get(origin+'/v1/lead-followups?through='+today)).status(),401);report.checks.push('Anonymous follow-up requests denied');
 await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();
 const panel=page.locator('section[aria-labelledby="overview-followups-title"]');await panel.getByText('P7H overdue inquiry',{exact:true}).waitFor();await panel.getByText('P7H today inquiry',{exact:true}).waitFor();assert.match(await panel.locator('.overview-followups-counts').innerText(),/1\s+Overdue/);assert.match(await panel.locator('.overview-followups-counts').innerText(),/1\s+Due today/);assert.ok((await panel.innerText()).includes(today));report.checks.push('Real sign-in shows exact overdue and today counts');
 await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.setViewportSize({width:1440,height:1000});report.checks.push('Follow-up summary fits mobile');
 await panel.getByRole('button',{name:'Open lead P7H overdue inquiry'}).click();await page.getByRole('heading',{name:'Lead details',exact:true}).waitFor();assert.equal(await page.getByLabel('Lead title',{exact:true}).inputValue(),'P7H overdue inquiry');report.checks.push('Selected follow-up opens its actual lead');
 await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'leads:read') WHERE id=$1",[member.id]);assert.equal((await page.request.get(origin+'/v1/lead-followups?through='+today)).status(),403);await page.getByRole('button',{name:'Refresh workspace',exact:true}).click();await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Workspace',exact:true}).click();await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();assert.equal(await page.getByRole('heading',{name:'Lead follow-ups',exact:true}).count(),0);report.checks.push('Live revocation denies endpoint and removes summary');
 assert.deepEqual(report.pageErrors,[]);report.passed=true;report.verifiedAt=new Date().toISOString();await fs.writeFile(path.join(root,'docs/rollout/phase7h-real-auth-browser.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();}
