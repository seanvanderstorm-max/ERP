import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {tenantAWriter,branchAId} from '../../dist/tests/helpers/principals.js';
import {databaseEnvironment} from '../../dist/src/config.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {createRecord} from '../../dist/src/commands/receipt.js';
import {withScope} from '../../dist/src/db/scope.js';
import {createApp} from '../../dist/src/http/app.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {provisionMembership,operatingGrants} from '../../dist/scripts/provision-identity.js';

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_phase6u_synthetic'||databaseEnvironment().testName!=='roof_phase2a_test')throw Error('Explicit isolated Phase 6U browser opt-in required');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const root=path.resolve('../..'),origin='http://127.0.0.1:8798',checks=[];
const db=await setupDatabase(),issuer=await testIssuer();let app,browser,page;
try{
 const grants=[...operatingGrants],member=await provisionMembership(db.owner,{issuer:issuer.url,subject:'test-user-a',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId],grants,operator:'phase6u-browser',reason:'Isolated claims browser test'});
 const ctx={...tenantAWriter,subject:member.id,branchIds:[branchAId],grants},customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'claims-browser-customer',payload:{displayName:'Synthetic claims customer'}})).result.record;
 const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'claims-browser-property',payload:{customerId:customer.id,addressLine1:'1 Test Avenue',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const job=(await createRecord(db.pool,ctx,{kind:'jobs',key:'claims-browser-job',payload:{branchId:branchAId,customerId:customer.id,propertyId:property.id,number:'CLAIMS-BROWSER',name:'Claims browser job'}})).result.record;
 app=createApp({pool:db.pool,identity:await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'})});await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8798});
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});page=await browser.newPage();page.setDefaultTimeout(30000);
 await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();
 const payload={jobId:job.id,jobRevision:job.revision,data:{carrier:'Synthetic carrier',claimReference:'BROWSER-1',lossDate:'2026-01-01',adjusterName:'',adjusterContact:'',status:'reported',notes:''}};
 const denied=await page.request.post(origin+'/v1/claims',{data:payload,headers:{'idempotency-key':'no-csrf'}});assert.equal(denied.status(),403);assert.equal((await withScope(db.pool,ctx,c=>c.query('SELECT count(*)::int n FROM roof_ops.insurance_claim'))).rows[0].n,0);checks.push('authenticated mutation without CSRF is refused without a claim');
 await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Jobs',exact:true}).click();await page.locator('article').filter({has:page.getByText('Claims browser job',{exact:true})}).getByRole('button',{name:'Open job',exact:true}).click();await page.getByRole('button',{name:'Open this job’s claims',exact:true}).click();await page.getByRole('button',{name:'New insurance claim',exact:true}).click();await page.getByLabel('Insurance carrier').fill('Synthetic carrier');await page.getByLabel('Claim reference').fill('BROWSER-1');await page.getByLabel('Loss date').fill('2026-01-01');await page.getByRole('button',{name:'Save claim',exact:true}).click();await page.getByText('Reported · revision 1',{exact:true}).waitFor();await page.getByRole('button',{name:'Edit claim',exact:true}).click();await page.getByLabel('Observed claim status').selectOption('under_review');await page.getByRole('button',{name:'Save claim',exact:true}).click();await page.getByText('Under review · revision 2',{exact:true}).waitFor();checks.push('authenticated browser creates and updates a job-scoped claim');
 const rows=await withScope(db.pool,ctx,c=>c.query('SELECT count(*)::int n FROM roof_ops.insurance_claim'));assert.equal(rows.rows[0].n,1);await fs.writeFile(path.join(root,'docs/rollout/phase6u-real-auth-browser.json'),JSON.stringify({verifiedAt:new Date().toISOString(),checks,method:'Isolated database and synthetic identity provider; no live data'},null,2)+'\n');console.log(JSON.stringify({checks}));
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();}
