import assert from 'node:assert/strict';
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

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_phase6v_synthetic'||databaseEnvironment().testName!=='roof_phase2a_test')throw Error('Explicit isolated Phase 6V browser opt-in required');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const root=path.resolve('../..'),origin='http://127.0.0.1:8799',checks=[],errors=[];
const db=await setupDatabase(),issuer=await testIssuer();let app,browser,page;
try{
 const grants=[...operatingGrants],member=await provisionMembership(db.owner,{issuer:issuer.url,subject:'test-user-a',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId],grants,operator:'phase6v-browser',reason:'Isolated supplements browser test'});
 const ctx={...tenantAWriter,subject:member.id,branchIds:[branchAId],grants},customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'supp-browser-customer',payload:{displayName:'Synthetic supplement customer'}})).result.record;
 const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'supp-browser-property',payload:{customerId:customer.id,addressLine1:'1 Test Avenue',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const job=(await createRecord(db.pool,ctx,{kind:'jobs',key:'supp-browser-job',payload:{branchId:branchAId,customerId:customer.id,propertyId:property.id,number:'SUPP-BROWSER',name:'Supplement browser job'}})).result.record;
 app=createApp({pool:db.pool,identity:await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'})});await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8799});
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});page=await browser.newPage();page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();
 await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Insurance claims',exact:true}).click();await page.getByRole('button',{name:'New insurance claim',exact:true}).click();await page.getByLabel('Insurance carrier').fill('Synthetic carrier');await page.getByLabel('Claim reference').fill('CLAIM-BROWSER');await page.getByLabel('Loss date').fill('2026-01-01');await page.getByRole('button',{name:'Save claim',exact:true}).click();await page.getByText('Reported · revision 1',{exact:true}).waitFor();
 const claimRow=await withScope(db.pool,ctx,c=>c.query('SELECT id,revision FROM roof_ops.insurance_claim WHERE job_id=$1',[job.id]));assert.equal(claimRow.rowCount,1);
 const data={title:'Synthetic roof scope',reference:'SUPP-1',description:'Observed additional work',requestedCents:'12345',responseCents:null,status:'draft',observedDate:'',notes:''};
 const denied=await page.request.post(origin+'/v1/supplements',{data:{claimId:claimRow.rows[0].id,claimRevision:1,data},headers:{'idempotency-key':'no-csrf-supp'}});assert.equal(denied.status(),403);assert.equal((await withScope(db.pool,ctx,c=>c.query('SELECT count(*)::int n FROM roof_ops.insurance_supplement'))).rows[0].n,0);checks.push('real authenticated session rejects supplement mutation without CSRF');
 await page.getByRole('button',{name:'Open supplements in Contracts',exact:true}).click();await page.getByRole('button',{name:'New supplement',exact:true}).click();await page.getByLabel('Supplement title').fill(data.title);await page.getByLabel('Supplement reference').fill(data.reference);await page.getByLabel('Supplement description').fill(data.description);await page.getByLabel('Requested amount observed').fill('123.45');await page.getByRole('button',{name:'Save supplement',exact:true}).click();await page.getByText('Requested: $123.45 · Response: Not recorded',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Edit supplement',exact:true}).click();await page.getByLabel('Response amount observed').fill('105.25');await page.getByLabel('Observed supplement status').selectOption('response_received');await page.getByRole('button',{name:'Save supplement',exact:true}).click();await page.getByText('Requested: $123.45 · Response: $105.25',{exact:true}).waitFor();await page.getByText('Revision 2',{exact:true}).waitFor();
 const rows=await withScope(db.pool,ctx,c=>c.query('SELECT data,revision FROM roof_ops.insurance_supplement WHERE claim_id=$1',[claimRow.rows[0].id]));assert.equal(rows.rowCount,1);assert.equal(rows.rows[0].revision,2);assert.equal(rows.rows[0].data.requestedCents,'12345');assert.equal(rows.rows[0].data.responseCents,'10525');checks.push('real browser creates and edits claim-linked supplement with exact stored cents');
 await page.getByRole('button',{name:'Open insurance claim',exact:true}).click();await page.getByRole('button',{name:'Edit claim',exact:true}).click();await page.getByLabel('Observed claim status').selectOption('under_review');await page.getByRole('button',{name:'Save claim',exact:true}).click();await page.getByText('Under review · revision 2',{exact:true}).waitFor();await page.getByRole('button',{name:'Open supplements in Contracts',exact:true}).click();await page.getByRole('button',{name:'Open supplement',exact:true}).click();await page.getByText(/linked claim has changed since this supplement was created/i).waitFor();checks.push('updating the claim marks its pinned supplement source stale');
 assert.deepEqual(errors,[]);console.log(JSON.stringify({checks,errors}));
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();}
