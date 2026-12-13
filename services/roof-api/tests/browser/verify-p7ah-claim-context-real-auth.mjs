import assert from 'node:assert/strict';
import path from 'node:path';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {databaseEnvironment} from '../../dist/src/config.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {contractFixture,acceptance,newJob} from '../../dist/tests/helpers/contract-fixture.js';
import {contractCommand} from '../../dist/src/contracts/service.js';
import {withScope} from '../../dist/src/db/scope.js';
import {createApp} from '../../dist/src/http/app.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {provisionMembership,operatingGrants} from '../../dist/scripts/provision-identity.js';

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_p7ah_synthetic'||databaseEnvironment().testName!=='roof_phase2a_test')throw Error('Explicit isolated P7AH browser opt-in required');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const root=path.resolve('../..'),origin='http://127.0.0.1:8836',errors=[];
const db=await setupDatabase(),issuer=await testIssuer();let app,browser;
try{
 const f=await contractFixture(db),record=(await f.record()).result.record;
 await contractCommand(db.pool,f.reviewer,'accept',acceptance(record),'p7ah-accept',record.id,1,f.contractOptions);
 const job=(await contractCommand(db.pool,f.ctx,'convert',newJob('P7AH-SYNTHETIC'),'p7ah-convert',record.id,2,f.contractOptions)).result.job;
 assert.ok(job?.id);
 const grants=[...operatingGrants],member=await provisionMembership(db.owner,{issuer:issuer.url,subject:'test-user-a',tenantId:f.ctx.tenantId,entityId:f.ctx.entityId,branchIds:[job.branchId],grants,operator:'p7ah-browser',reason:'Isolated signed-in contract context test'});
 const ctx={...f.ctx,subject:member.id,branchIds:[job.branchId],grants};
 app=createApp({pool:db.pool,identity:await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'}),contracts:f.contractOptions});
 await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8836});
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});const page=await browser.newPage();page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));
 await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();
 await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Insurance claims',exact:true}).click();await page.getByRole('button',{name:'New insurance claim',exact:true}).click();
 await page.getByLabel('Insurance carrier').fill('Synthetic carrier');await page.getByLabel('Claim reference').fill('P7AH-CLAIM');await page.getByLabel('Loss date').fill('2026-01-01');await page.getByRole('button',{name:'Save claim',exact:true}).click();await page.getByText('Reported · revision 1',{exact:true}).waitFor();
 const counts=()=>withScope(db.pool,ctx,async c=>{const out={};for(const table of ['insurance_claim','insurance_supplement','contract','contract_conversion','audit_event'])out[table]=(await c.query(`SELECT count(*)::int n FROM roof_ops.${table}`)).rows[0].n;return out;});
 const before=await counts(),panel=page.getByRole('region',{name:'Claim and contract context'});
 await panel.getByRole('button',{name:'Review contract and supplements'}).click();await panel.getByText(/Conversion retained accepted contract revision/).waitFor();
 assert.match(await panel.innerText(),/synthetic.*not a legally accepted contract/i);assert.match(await panel.innerText(),/No supplements were returned/);assert.deepEqual(await counts(),before,'read-only context must not create records');
 await page.getByRole('button',{name:'Open supplements in Contracts',exact:true}).click();await page.getByRole('button',{name:'New supplement',exact:true}).click();await page.getByLabel('Supplement title').fill('Synthetic extra scope');await page.getByLabel('Requested amount observed').fill('123.45');await page.getByRole('button',{name:'Save supplement',exact:true}).click();
 await page.getByText('Requested: $123.45 · Response: Not recorded',{exact:true}).waitFor();await page.getByRole('button',{name:'Open insurance claim',exact:true}).click();await panel.getByRole('button',{name:'Review contract and supplements'}).waitFor();
 const afterSave=await counts();await panel.getByRole('button',{name:'Review contract and supplements'}).click();await panel.getByText('Synthetic extra scope',{exact:true}).waitFor();assert.match(await panel.innerText(),/\$123\.45/);assert.match(await panel.innerText(),/not insurer approval/i);assert.deepEqual(await counts(),afterSave,'refresh must not create records');
 assert.deepEqual(errors,[]);console.log('PASS signed-in P7AH context with converted synthetic contract, actual supplement, invalidation and no review writes');
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();}
