import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {tenantAWriter,branchAId,branchA2Id} from '../../dist/tests/helpers/principals.js';
import {receiptPng} from '../../dist/tests/helpers/material-receipt-fixture.js';
import {databaseEnvironment} from '../../dist/src/config.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {createRecord,editRecord} from '../../dist/src/commands/receipt.js';
import {uploadDocument} from '../../dist/src/documents/service.js';
import {withScope} from '../../dist/src/db/scope.js';
import {createApp} from '../../dist/src/http/app.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {provisionMembership,operatingGrants} from '../../dist/scripts/provision-identity.js';

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_phase6n_synthetic'||databaseEnvironment().testName!=='roof_phase2a_test')throw Error('Explicit isolated identity review browser opt-in required');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const root=path.resolve('../..'),artifacts=path.join(root,'artifacts/browser/phase6n');await fs.mkdir(artifacts,{recursive:true});
const db=await setupDatabase(),issuer=await testIssuer(),origin='http://127.0.0.1:8792',report={checks:[],pageErrors:[],previewDatabaseReset:false};let app,browser,writer,limited;
const check=s=>{report.checks.push(s);console.log('PASS '+s);};
try{
 const branchIds=[branchAId,branchA2Id],grants=[...operatingGrants];
 const member=await provisionMembership(db.owner,{issuer:issuer.url,subject:'test-user-a',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds,grants,operator:'identity-review-browser',reason:'Isolated synthetic identity review'});
 await provisionMembership(db.owner,{issuer:issuer.url,subject:'identity-limited',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds,grants:grants.filter(g=>g!=='jobs:update'),operator:'identity-review-browser',reason:'Isolated limited-access identity review'});
 const ctx={...tenantAWriter,subject:member.id,branchIds,grants};
 const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'identity-browser-customer',payload:{displayName:'Browser identity customer'}})).result.record;
 async function property(key,address){return (await createRecord(db.pool,ctx,{kind:'properties',key,payload:{customerId:customer.id,addressLine1:address,city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;}
 const current=await property('identity-browser-current','10 Test Lane'),alternate=await property('identity-browser-alternate','20 Test Lane');
 async function job(key,name){return (await createRecord(db.pool,ctx,{kind:'jobs',key,payload:{branchId:branchAId,customerId:customer.id,propertyId:current.id,number:key,name,state:'draft'}})).result.record;}
 const free=await job('IDENTITY-FREE','Browser identity free'),retained=await job('IDENTITY-RETAINED','Browser identity retained');
 await uploadDocument(db.pool,ctx,{jobId:retained.id,key:'identity-browser-document',filename:'private.png',mediaType:'image/png',bytes:receiptPng});
 async function business(){return withScope(db.pool,ctx,async c=>{const values=[];for(const table of ['job','audit_event','document','document_version','document_audit'])values.push([table,(await c.query(`SELECT to_jsonb(t)::text AS row FROM roof_ops.${table} t ORDER BY to_jsonb(t)::text`)).rows]);return values;},true);}
 let before=await business();
 app=createApp({pool:db.pool,identity:await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'})});await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8792});
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 async function pageFor(subject){issuer.control.subject=subject;const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();page.setDefaultTimeout(30000);page.on('pageerror',e=>report.pageErrors.push(e.message));await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();return page;}
 async function openJob(page,name){await page.getByRole('navigation',{name:'Main navigation',exact:true}).getByRole('button',{name:'Jobs',exact:true}).click();await page.locator('article').filter({has:page.getByText(name,{exact:true})}).getByRole('button',{name:'Open job',exact:true}).click();await page.getByRole('heading',{name:'Job details',exact:true}).waitFor();}
 writer=await pageFor('test-user-a');await openJob(writer,'Browser identity free');await writer.getByText('Review job identity',{exact:true}).click();
 await writer.getByText('This check does not change the job, reserve the result or authorize a correction or transfer.',{exact:false}).waitFor();await writer.getByRole('button',{name:'Check identity',exact:true}).click();await writer.getByText('The selected details match this job.',{exact:false}).waitFor();check('unchanged identity is advisory');
 await writer.getByLabel('Proposed property',{exact:true}).selectOption(alternate.id);await writer.getByRole('button',{name:'Check identity',exact:true}).click();await writer.getByText('No retained dependency was found for the selected details at this check.',{exact:false}).waitFor();check('eligible identity review is advisory and does not update job');
 let releaseCheck,notifyStarted;const paused=new Promise(resolve=>{releaseCheck=resolve;}),started=new Promise(resolve=>{notifyStarted=resolve;});
 await writer.route('**/identity-check',async route=>{notifyStarted();await paused;await route.continue();});
 const lateResponse=writer.waitForResponse(r=>r.url().endsWith('/identity-check'));await writer.getByRole('button',{name:'Check identity',exact:true}).click();await started;
 await writer.getByText('Review job identity',{exact:true}).click();releaseCheck();await lateResponse;await writer.unroute('**/identity-check');await writer.getByText('Review job identity',{exact:true}).click();
 assert.equal(await writer.getByText('No retained dependency was found for the selected details at this check.',{exact:false}).count(),0);check('closing the panel discards a late advisory response');
 const session=await (await writer.request.get(origin+'/auth/session')).json(),endpoint=origin+'/v1/operating-records/jobs/'+free.id+'/identity-check',input={branchId:branchAId,customerId:customer.id,propertyId:alternate.id};
 assert.equal((await writer.request.post(endpoint,{data:input,headers:{origin,'if-match':'"1"'}})).status(),403);
 assert.equal((await writer.request.post(endpoint,{data:input,headers:{origin,'if-match':'"2"','x-csrf-token':session.csrfToken}})).status(),409);check('missing CSRF and stale revision are rejected');
 assert.deepEqual(await business(),before,'Identity review must not mutate retained records');
 // Simulate an authorized colleague changing this isolated job while the review stays open.
 await editRecord(db.pool,ctx,{kind:'jobs',id:free.id,expectedRevision:1,payload:{name:'Browser identity free updated'}});before=await business();
 await writer.getByRole('button',{name:'Check identity',exact:true}).click();await writer.getByText('This job changed. Refresh the workspace before reviewing it again.',{exact:true}).waitFor();check('the panel explains a stale job revision');
 await writer.getByRole('button',{name:'Refresh workspace',exact:true}).click();await writer.getByRole('heading',{name:'Job details',exact:true}).waitFor();
 await writer.getByRole('button',{name:'Back to jobs',exact:true}).click();await openJob(writer,'Browser identity retained');await writer.getByText('Review job identity',{exact:true}).click();await writer.getByLabel('Proposed property',{exact:true}).selectOption(alternate.id);await writer.getByRole('button',{name:'Check identity',exact:true}).click();await writer.getByText('Retained records require review before these details can change.',{exact:false}).waitFor();check('retained private document blocks proposed property change without disclosing its details');
 await writer.setViewportSize({width:390,height:844});assert.equal(await writer.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await writer.screenshot({path:path.join(artifacts,'identity-review-mobile.png'),animations:'disabled'});check('identity review fits a mobile viewport');
 limited=await pageFor('identity-limited');await openJob(limited,'Browser identity free updated');assert.equal(await limited.getByText('Review job identity',{exact:true}).count(),0);
 const limitedSession=await (await limited.request.get(origin+'/auth/session')).json();assert.equal((await limited.request.post(endpoint,{data:input,headers:{origin,'if-match':'"2"','x-csrf-token':limitedSession.csrfToken}})).status(),403);check('read-only member cannot see or call the identity review');
 assert.deepEqual(await business(),before,'Identity review must not change jobs, evidence or business audit history');assert.deepEqual(report.pageErrors,[]);check('business records and private evidence remain unchanged');
 await fs.writeFile(path.join(root,'docs/rollout/phase6n-browser-verification.json'),JSON.stringify({verifiedAt:new Date().toISOString(),...report},null,2)+'\n');
}catch(e){console.log(String(e));for(const [name,page] of [['writer',writer],['limited',limited]])if(page){console.log(name+' '+await page.locator('body').innerText({timeout:3000}).then(s=>s.slice(-4500)).catch(()=>'<unavailable>'));await page.screenshot({path:path.join(artifacts,name+'-failure.png'),timeout:5000}).catch(()=>{});}throw e;}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();}
