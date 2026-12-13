import assert from 'node:assert/strict';
import path from 'node:path';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {tenantAWriter,branchAId} from '../../dist/tests/helpers/principals.js';
import {databaseEnvironment} from '../../dist/src/config.js';
import {withScope} from '../../dist/src/db/scope.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {createApp} from '../../dist/src/http/app.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {provisionMembership,operatingGrants} from '../../dist/scripts/provision-identity.js';

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_p7b_synthetic'||databaseEnvironment().testName!=='roof_phase2a_test')throw Error('Explicit isolated P7B browser opt-in required');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const origin='http://127.0.0.1:8802',root=path.resolve('../..'),checks=[],errors=[];
const db=await setupDatabase(),issuer=await testIssuer();let app,browser;
try{
 const grants=operatingGrants.filter(g=>['scope:read','customers:read','properties:read','jobs:read','jobs:create'].includes(g));
 const member=await provisionMembership(db.owner,{issuer:issuer.url,subject:'test-user-a',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId],grants,operator:'p7b-browser',reason:'Isolated large catalog browser test'});
 const ctx={...tenantAWriter,subject:member.id,branchIds:[branchAId],grants};
 await withScope(db.owner,ctx,async c=>{
  await c.query(`INSERT INTO roof_ops.customer(tenant_id,entity_id,id,display_name) SELECT $1,$2,('a0000000-0000-4000-8000-'||lpad(to_hex(n),12,'0'))::uuid,'Customer '||n FROM generate_series(1,2001) n`,[ctx.tenantId,ctx.entityId]);
  await c.query(`INSERT INTO roof_ops.property(tenant_id,entity_id,id,customer_id,address_line1,city,state_code,postal_code) SELECT $1,$2,('b0000000-0000-4000-8000-'||lpad(to_hex(n),12,'0'))::uuid,('a0000000-0000-4000-8000-'||lpad(to_hex(n),12,'0'))::uuid,n||' Test Way','Austin','TX','78701' FROM generate_series(1,2001) n`,[ctx.tenantId,ctx.entityId]);
  await c.query(`INSERT INTO roof_ops.job(tenant_id,entity_id,id,branch_id,customer_id,property_id,number,name) SELECT $1,$2,('c0000000-0000-4000-8000-'||lpad(to_hex(n),12,'0'))::uuid,$3,('a0000000-0000-4000-8000-'||lpad(to_hex(n),12,'0'))::uuid,('b0000000-0000-4000-8000-'||lpad(to_hex(n),12,'0'))::uuid,'J-'||n,'Roof '||n FROM generate_series(1,2001) n`,[ctx.tenantId,ctx.entityId,branchAId]);
 });
 app=createApp({pool:db.pool,identity:await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'})});await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8802});
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const page=await browser.newPage();page.setDefaultTimeout(60000);page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();
 await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Jobs',exact:true}).click();await page.getByRole('button',{name:'Last page'}).click();await page.getByText('Showing 2001–2001 of 2,001 loaded records').waitFor();await page.getByText('Roof 2001',{exact:true}).waitFor();await page.getByRole('button',{name:'Open job'}).click();await page.getByRole('heading',{name:'Job details',exact:true}).waitFor();await page.getByText('Number J-2001 · draft').waitFor();
 await page.getByRole('button',{name:'Back to jobs'}).click();await page.getByRole('button',{name:'New job'}).click();await page.getByLabel('Customer',{exact:true}).selectOption({label:'Customer 2001'});await page.getByLabel('Property',{exact:true}).selectOption({label:'2001 Test Way, Austin'});checks.push('Real sign-in and database load 2,001 of each base kind, open the last job and select its customer and property');
 await page.close();
 const changed=await browser.newPage();changed.setDefaultTimeout(60000);changed.on('pageerror',e=>errors.push(e.message));let mutated=false;
 await changed.route('**/v1/workspace-catalog/check',async route=>{if(!mutated){mutated=true;await withScope(db.owner,ctx,c=>c.query(`UPDATE roof_ops.customer SET display_name='Changed during loading',revision=revision+1,updated_at=clock_timestamp() WHERE id=('a0000000-0000-4000-8000-'||lpad(to_hex(1),12,'0'))::uuid`));}await route.continue();});
 await changed.goto(origin+'/workspace');await changed.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();await changed.getByRole('heading',{name:'Workspace unavailable',exact:true}).waitFor();assert.equal(await changed.getByRole('heading',{name:'Your workspace',exact:true}).count(),0);assert.equal(await changed.getByText('Roof 2001',{exact:true}).count(),0);assert.ok(mutated);checks.push('Cross-catalog change during loading prevents partial workspace display');
 assert.deepEqual(errors,[]);console.log(JSON.stringify({checks,errors}));
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();}
