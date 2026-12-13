import assert from 'node:assert/strict';
import path from 'node:path';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {tenantAWriter,branchAId} from '../../dist/tests/helpers/principals.js';
import {databaseEnvironment} from '../../dist/src/config.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {createRecord} from '../../dist/src/commands/receipt.js';
import {createApp} from '../../dist/src/http/app.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {provisionMembership,operatingGrants} from '../../dist/scripts/provision-identity.js';

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_p7a_synthetic'||databaseEnvironment().testName!=='roof_phase2a_test')throw Error('Explicit isolated P7A browser opt-in required');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const root=path.resolve('../..'),origin='http://127.0.0.1:8801',checks=[],errors=[],requests=[];
const db=await setupDatabase(),issuer=await testIssuer();let app,browser,page;
try{
 const grants=[...operatingGrants],member=await provisionMembership(db.owner,{issuer:issuer.url,subject:'test-user-a',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId],grants,operator:'p7a-browser',reason:'Isolated search browser test'});
 const ctx={...tenantAWriter,subject:member.id,branchIds:[branchAId],grants};
 const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'search-browser-customer',payload:{displayName:'Search synthetic customer'}})).result.record;
 const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'search-browser-property',payload:{customerId:customer.id,addressLine1:'1 Test Avenue',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 await createRecord(db.pool,ctx,{kind:'jobs',key:'search-browser-job',payload:{branchId:branchAId,customerId:customer.id,propertyId:property.id,number:'SEARCH-BROWSER',name:'Search synthetic roof'}});
 app=createApp({pool:db.pool,identity:await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'})});await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8801});
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});page=await browser.newPage();page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(new URL(r.url()).pathname==='/v1/workspace-search')requests.push({url:r.url(),method:r.method(),body:r.postDataJSON()});});
 await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();
 const denied=await page.request.post(origin+'/v1/workspace-search',{data:{query:'Search synthetic',kind:'jobs',limit:25}});assert.equal(denied.status(),403);checks.push('authenticated search POST rejects missing CSRF');
 await page.getByRole('textbox',{name:'Search jobs and customers'}).fill('Search synthetic');await page.getByText('Search synthetic roof',{exact:true}).waitFor();await page.getByText('Search synthetic customer',{exact:true}).waitFor();
 assert.ok(requests.length>=2);assert.ok(requests.every(r=>r.url===origin+'/v1/workspace-search'&&r.method==='POST'&&r.body.query==='Search synthetic'));checks.push('authenticated search returns permitted jobs and customers without query text in URLs');
 await page.getByRole('button',{name:'Open customer'}).click();await page.getByRole('heading',{name:'Search synthetic customer',level:2,exact:true}).waitFor();await page.getByRole('button',{name:'Back to search'}).click();await page.getByText('Search synthetic roof',{exact:true}).waitFor();await page.getByRole('button',{name:'Open job'}).click();await page.getByRole('heading',{name:'Job details',exact:true}).waitFor();await page.getByText('Number SEARCH-BROWSER · draft').waitFor();checks.push('authenticated scoped detail opens current customer and job');
 assert.deepEqual(errors,[]);console.log(JSON.stringify({checks,errors}));
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();}
