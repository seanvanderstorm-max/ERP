import assert from 'node:assert/strict';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
const origin='http://127.0.0.1:8820',root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('No database access allowed');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8820});
const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`;
const identity={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[uid(4)],grants:['scope:read','customers:read','properties:read','jobs:read','jobs:create']};
let browser,disabled=false,moved=false,branchDisabled=false,changed=false,importCalls=[],errors=[];
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true}),page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.origin!==origin)return route.abort();
  if(url.pathname==='/auth/session')return route.fulfill({status:200,json:{context:identity,csrfToken:'synthetic-csrf'}});
  if(url.pathname==='/health')return route.fulfill({status:200,json:{service:'roof-operational-api',status:'ok',scannerConfigured:false,realDataReady:false}});
  if(url.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic company'}],branches:branchDisabled?[]:[{id:uid(4),name:'Main'}]}});
  if(url.pathname==='/v1/workspace-catalog/customers')return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:'a'.repeat(64),records:[{id:uid(10),tenantId:identity.tenantId,entityId:identity.entityId,revision:1,disabledAt:disabled?'2026-01-01':null}],nextCursor:null}});
  if(url.pathname==='/v1/workspace-catalog/properties')return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:'b'.repeat(64),records:[{id:uid(20),tenantId:identity.tenantId,entityId:identity.entityId,revision:1,customerId:uid(moved?11:10)}],nextCursor:null}});
  if(url.pathname==='/v1/workspace-catalog/jobs')return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:'c'.repeat(64),records:[{id:uid(30),tenantId:identity.tenantId,entityId:identity.entityId,branchId:uid(4),customerId:uid(10),propertyId:uid(20),revision:1,state:'draft'}],nextCursor:null}});
  if(url.pathname==='/v1/workspace-catalog/check'){const body=req.postDataJSON(),fingerprints=Object.fromEntries(body.kinds.map(k=>[k,(k==='customers'?(changed?'d':'a'):k==='properties'?'b':'c').repeat(64)]));return route.fulfill({status:200,json:{scope:identity,fingerprints}});}
  if(url.pathname==='/v1/bulk/import-reviewed-jobs'){
   assert.equal(req.headers()['x-csrf-token'],'synthetic-csrf');const body=req.postDataJSON();importCalls.push(body);
   if(importCalls.length===1)return route.fulfill({status:503,json:{message:'Synthetic lost response'}});
   return route.fulfill({status:200,json:{kind:'jobs',accepted:1,replayed:true,mappings:[{sourceId:body.rows[0].sourceId,destinationId:uid(30)}]}});
  }
  if(url.pathname.startsWith('/v1/'))throw Error('Unexpected protected request '+url.pathname);return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('button',{name:'Import & export',exact:true}).click();
 const panel=page.getByRole('region',{name:'Import draft jobs using crosswalks'});await panel.getByRole('heading',{name:'Import draft jobs using crosswalks'}).waitFor();
 await panel.getByRole('button',{name:'Show available RoofUs branches'}).click();await panel.getByText('Main:',{exact:false}).waitFor();assert.equal(await panel.getByText(uid(4),{exact:true}).count(),1);
 const csv=`sourceId,branchId,customerId,propertyId,number,name\n 009 ,${uid(4)}, 001 , 002 ,J-001,Synthetic Roof\n`;
 const crosswalk=(kind,mappings)=>({format:'roofus-source-crosswalk-v1',kind,fileSha256:'f'.repeat(64),tenantId:identity.tenantId,entityId:identity.entityId,mappings});
 const customers=crosswalk('customers',[{sourceId:' 001 ',destinationId:uid(10)}]),properties=crosswalk('properties',[{sourceId:' 002 ',destinationId:uid(20)}]);
 await panel.getByLabel('Choose job CSV for crosswalk import').setInputFiles({name:'jobs.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
 await panel.getByLabel('Choose customer crosswalk JSON for job import').setInputFiles({name:'customers.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(customers))});
 await panel.getByLabel('Choose property crosswalk JSON for job import').setInputFiles({name:'properties.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(properties))});
 await panel.getByRole('button',{name:'Review draft job import'}).click();await panel.getByText('Checked 1 job rows',{exact:false}).waitFor();assert.equal(importCalls.length,0);assert.equal(await panel.getByRole('button',{name:'Save reviewed draft jobs'}).isDisabled(),true);
 await panel.getByRole('checkbox',{name:'I reviewed these links and understand new draft jobs will be created.'}).check();branchDisabled=true;await panel.getByRole('button',{name:'Save reviewed draft jobs'}).click();await panel.getByText('A selected branch is no longer available.',{exact:false}).waitFor();assert.equal(importCalls.length,0);
 branchDisabled=false;disabled=true;await panel.getByRole('button',{name:'Save reviewed draft jobs'}).click();await panel.getByText('A customer or property link is unavailable or no longer matches.',{exact:false}).waitFor();assert.equal(importCalls.length,0);
 disabled=false;await panel.getByRole('button',{name:'Save reviewed draft jobs'}).click();await panel.getByText('Synthetic lost response',{exact:false}).waitFor();assert.equal(importCalls.length,1);
 assert.deepEqual(importCalls[0].rows,[{sourceId:' 009 ',record:{branchId:uid(4),customerId:uid(10),propertyId:uid(20),number:'J-001',name:'Synthetic Roof',state:'draft'}}]);
 await panel.getByRole('button',{name:'Retry reviewed job import'}).click();await panel.getByText('Job import complete:',{exact:false}).waitFor();assert.deepEqual(importCalls[0],importCalls[1]);
 moved=true;await panel.getByRole('button',{name:'Download job crosswalk JSON'}).click();await panel.getByText('A customer or property link is unavailable or no longer matches.',{exact:false}).waitFor();moved=false;
 const pending=page.waitForEvent('download');await panel.getByRole('button',{name:'Download job crosswalk JSON'}).click();const stream=await (await pending).createReadStream(),parts=[];for await(const part of stream)parts.push(part);const report=JSON.parse(Buffer.concat(parts).toString('utf8'));assert.equal(report.kind,'jobs');assert.deepEqual(report.mappings,[{sourceId:' 009 ',destinationId:uid(30)}]);
 await panel.getByRole('button',{name:'Start another job import'}).click();const tooMany='sourceId,branchId,customerId,propertyId,number,name\n'+Array.from({length:101},(_,i)=>`id${i},${uid(4)}, 001 , 002 ,J-${i},Job`).join('\n')+'\n';await panel.getByLabel('Choose job CSV for crosswalk import').setInputFiles({name:'large.csv',mimeType:'text/csv',buffer:Buffer.from(tooMany)});await panel.getByText('Choose a CSV containing 1 to 100 job rows.',{exact:true}).waitFor();
 await panel.getByLabel('Choose job CSV for crosswalk import').setInputFiles({name:'jobs.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});const wrong={...customers,entityId:uid(99)};await panel.getByLabel('Choose customer crosswalk JSON for job import').setInputFiles({name:'wrong.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(wrong))});await panel.getByRole('alert').waitFor();
 assert.equal(importCalls.length,2);identity.grants.push('claims:read');await page.getByRole('button',{name:'Refresh workspace'}).click();await panel.getByRole('heading',{name:'Import draft jobs using crosswalks'}).waitFor();assert.equal(await panel.getByText('Job CSV:',{exact:false}).count(),0);assert.equal(await panel.getByText('Main:',{exact:false}).count(),0);
 assert.deepEqual(errors,[]);await context.close();console.log('PASS reviewed job import, exact retry, private crosswalk and access/scope/input safeguards');
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
