import assert from 'node:assert/strict';
import path from 'node:path';
import {mockCatalogPage,mockCatalogCheck} from './catalog-fixture.mjs';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
const origin='http://127.0.0.1:8835',root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('No database expected');}},authenticate:async()=>{throw Error('No server authentication expected');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8835});
const uid=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`,branch=uid(3),job={id:uid(4),branchId:branch,customerId:uid(5),propertyId:uid(6),revision:1,name:'Test job',number:'TEST',state:'draft'};
const claim={id:uid(7),jobId:job.id,branchId:branch,revision:2,source:{branchId:branch,customerId:job.customerId,propertyId:job.propertyId,revision:1},data:{carrier:'Test carrier',claimReference:'TEST-CLAIM',lossDate:'2026-01-01',status:'reported',notes:'',adjusterName:'',adjusterContact:''}};
const supp={id:uid(8),jobId:job.id,branchId:branch,claimId:claim.id,revision:1,source:{jobId:job.id,branchId:branch,claimRevision:1,claimSnapshot:{id:claim.id,revision:1}},sourceStale:true,data:{title:'Test supplement',status:'prepared',requestedCents:'12345',responseCents:null}};
const contract={record:{id:uid(9),jobId:job.id,branchId:branch,customerId:job.customerId,propertyId:job.propertyId,revision:3,state:'converted',title:'Synthetic contract'},conversion:{contractId:uid(9),jobId:job.id,contractRevision:2,snapshot:{job,contractId:uid(9),contractRevision:2,mode:'synthetic',legalAccepted:false,handoff:{}}}};
const grants=['scope:read','jobs:read','claims:read','supplements:read','supplements:write','contracts:read','deliveries:read','proposals:read','estimates:read','inspections:read','customers:read','properties:read'];
const identity={subject:uid(1),tenantId:uid(2),entityId:uid(10),branchIds:[branch],grants};let browser;
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));let contractMode='valid',writes=0,jobRevision=1,releaseSave,signalSave;let saveStarted=new Promise(resolve=>{signalSave=resolve;});
 await page.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session')return route.fulfill({status:200,json:{context:identity,csrfToken:'synthetic'}});
  if(u.pathname==='/health')return route.fulfill({status:200,json:{service:'roof-operational-api',status:'ok',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic'}],branches:[{id:branch,name:'Main'}]}});
  if(u.pathname==='/v1/workspace-catalog/check')return route.fulfill({status:200,json:mockCatalogCheck(req.postDataJSON().kinds,identity)});
  if(u.pathname.startsWith('/v1/workspace-catalog/'))return route.fulfill({status:200,json:mockCatalogPage(u,u.pathname.endsWith('/jobs')?[job]:[],identity)});
  if(u.pathname==='/v1/operating-records/jobs/'+job.id)return route.fulfill({status:200,json:{...job,revision:jobRevision}});
  if(u.pathname==='/v1/claims')return route.fulfill({status:200,json:{records:[claim],nextCursor:null}});
  if(u.pathname==='/v1/claims/'+claim.id+'/versions')return route.fulfill({status:200,json:{records:[],nextVersion:null}});
  if(u.pathname==='/v1/claims/'+claim.id)return route.fulfill({status:200,json:claim});
  if(u.pathname==='/v1/supplements'&&req.method()==='POST'){writes++;signalSave();await new Promise(resolve=>{releaseSave=resolve;});return route.fulfill({status:503,json:{error:{message:'Synthetic uncertain outcome'}}});}
  if(u.pathname==='/v1/supplements')return route.fulfill({status:200,json:{items:[supp],nextCursor:null}});
  if(u.pathname==='/v1/jobs/'+job.id+'/contract-handoff'){if(contractMode==='missing')return route.fulfill({status:404,json:{message:'Unavailable'}});const value=structuredClone(contract);if(contractMode==='wrong')value.conversion.snapshot.contractRevision=99;return route.fulfill({status:200,json:value});}
  if(u.pathname.startsWith('/v1/')){if(req.method()!=='GET'&&u.pathname!=='/v1/workspace-catalog/check')writes++;return route.fulfill({status:200,json:{records:[],nextCursor:null}});}
  return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('button',{name:'Insurance claims',exact:true}).click();await page.getByRole('button',{name:'Open claim',exact:true}).click();
 const panel=page.getByRole('region',{name:'Claim and contract context'});await panel.getByRole('button',{name:'Review contract and supplements'}).click();await panel.getByText(/Conversion retained accepted contract revision 2/).waitFor();assert.match(await panel.innerText(),/\$123\.45/);assert.match(await panel.innerText(),/Not recorded/);assert.match(await panel.innerText(),/differs from current claim/);
 contractMode='wrong';await panel.getByRole('button',{name:'Refresh context'}).click();await panel.getByRole('alert').waitFor();assert.equal(await panel.getByText('Synthetic contract',{exact:false}).count(),0);
 contractMode='missing';await panel.getByRole('button',{name:'Review contract and supplements'}).click();await panel.getByText(/No accessible controlled contract handoff/).waitFor();assert.equal(writes,0);
 jobRevision=2;await panel.getByRole('button',{name:'Refresh context'}).click();await panel.getByRole('alert').waitFor();assert.match(await panel.getByRole('alert').innerText(),/job or claim changed/i);jobRevision=1;
 contractMode='valid';await panel.getByRole('button',{name:'Review contract and supplements'}).click();await panel.getByText(/Conversion retained accepted contract revision 2/).waitFor();
 await page.getByRole('button',{name:'Open supplements in Contracts',exact:true}).click();
 await page.getByRole('button',{name:'New supplement',exact:true}).click();await page.getByLabel('Supplement title').fill('Another observation');await page.getByRole('button',{name:'Save supplement',exact:true}).click();await saveStarted;
 assert.equal(await panel.count(),0,'editing the supplement unmounts the earlier claim context');releaseSave();await page.getByText(/The save may have completed/).waitFor();
 saveStarted=new Promise(resolve=>{signalSave=resolve;});await page.getByRole('button',{name:'Retry same supplement save',exact:true}).click();await saveStarted;
 await page.getByRole('button',{name:'Open insurance claim',exact:true}).click();releaseSave();
 await panel.getByRole('button',{name:'Review contract and supplements'}).waitFor();assert.equal(await panel.getByText(/Conversion retained accepted contract revision/).count(),0,'unmount and reopen cannot retain context from earlier claim view');
 assert.equal(writes,2);assert.deepEqual(errors,[]);console.log('PASS claim context, stale job, uncertain-save invalidation, unmount and no unexpected writes');
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
