import assert from 'node:assert/strict';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
const origin='http://127.0.0.1:8820',root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('No database access allowed');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8820});
const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`;
const identity={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[uid(4)],grants:['scope:read','customers:read','properties:read','properties:create']};
let browser,disabled=false,moved=false,importCalls=[],errors=[];
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true}),page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());if(url.origin!==origin)return route.abort();
  if(url.pathname==='/auth/session')return route.fulfill({status:200,json:{context:identity,csrfToken:'synthetic-csrf'}});
  if(url.pathname==='/health')return route.fulfill({status:200,json:{service:'roof-operational-api',status:'ok',scannerConfigured:false,realDataReady:false}});
  if(url.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic company'}],branches:[{id:identity.branchIds[0],name:'Main'}]}});
  if(url.pathname==='/v1/workspace-catalog/customers')return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:'a'.repeat(64),records:[{id:uid(10),tenantId:identity.tenantId,entityId:identity.entityId,revision:1,disabledAt:disabled?'2026-01-01':null}],nextCursor:null}});
  if(url.pathname==='/v1/workspace-catalog/properties')return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:'b'.repeat(64),records:[{id:uid(20),tenantId:identity.tenantId,entityId:identity.entityId,revision:1,customerId:uid(moved?11:10)}],nextCursor:null}});
  if(url.pathname==='/v1/workspace-catalog/check'){const body=req.postDataJSON(),fingerprints=Object.fromEntries(body.kinds.map(k=>[k,(k==='customers'?'a':'b').repeat(64)]));return route.fulfill({status:200,json:{scope:identity,fingerprints}});}
  if(url.pathname==='/v1/bulk/import-reviewed-properties'){
   assert.equal(req.headers()['x-csrf-token'],'synthetic-csrf');const body=req.postDataJSON();importCalls.push(body);
   if(importCalls.length===1)return route.fulfill({status:503,json:{message:'Synthetic lost response'}});
   return route.fulfill({status:200,json:{kind:'properties',accepted:1,replayed:true,mappings:[{sourceId:body.rows[0].sourceId,destinationId:uid(20)}]}});
  }
  if(url.pathname.startsWith('/v1/'))throw Error('Unexpected protected request '+url.pathname);return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('button',{name:'Import & export',exact:true}).click();
 const panel=page.getByRole('region',{name:'Import properties using customer crosswalk'});await panel.getByRole('heading',{name:'Import properties using customer crosswalk'}).waitFor();
 const csv='sourceId,customerId,addressLine1,city,stateCode,postalCode\n 009 , 001 ,1 Synthetic Lane,Austin,TX,00123\n';
 const crosswalk={format:'roofus-source-crosswalk-v1',kind:'customers',fileSha256:'f'.repeat(64),tenantId:identity.tenantId,entityId:identity.entityId,mappings:[{sourceId:' 001 ',destinationId:uid(10)}]};
 await panel.getByLabel('Choose property CSV for crosswalk import').setInputFiles({name:'properties.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
 await panel.getByLabel('Choose customer crosswalk JSON for property import').setInputFiles({name:'customers.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(crosswalk))});
 await panel.getByRole('button',{name:'Review property import'}).click();await panel.getByText('Checked 1 property rows against the accessible customer list.',{exact:false}).waitFor();
 assert.equal(importCalls.length,0);assert.equal(await panel.getByRole('button',{name:'Save reviewed properties'}).isDisabled(),true);
 await panel.getByRole('checkbox',{name:'I reviewed these links and understand new property records will be created.'}).check();disabled=true;
 await panel.getByRole('button',{name:'Save reviewed properties'}).click();await panel.getByRole('alert').waitFor();assert.equal(importCalls.length,0,'disabled customer must prevent a save');
 disabled=false;await panel.getByRole('button',{name:'Save reviewed properties'}).click();await panel.getByText('Synthetic lost response',{exact:false}).waitFor();assert.equal(importCalls.length,1);
 assert.equal(importCalls[0].rows[0].sourceId,' 009 ');assert.equal(importCalls[0].rows[0].record.customerId,uid(10));assert.equal(importCalls[0].rows[0].record.postalCode,'00123');
 await panel.getByRole('button',{name:'Retry reviewed property import'}).click();await panel.getByText('Property import complete:',{exact:false}).waitFor();assert.equal(importCalls.length,2);assert.deepEqual(importCalls[1],importCalls[0]);
 moved=true;await panel.getByRole('button',{name:'Download property crosswalk JSON'}).click();await panel.getByText('An imported property or its customer link is no longer available.',{exact:true}).waitFor();moved=false;
 const pending=page.waitForEvent('download');await panel.getByRole('button',{name:'Download property crosswalk JSON'}).click();const stream=await (await pending).createReadStream(),parts=[];for await(const chunk of stream)parts.push(chunk);const report=JSON.parse(Buffer.concat(parts).toString('utf8'));
 assert.equal(report.kind,'properties');assert.deepEqual(report.mappings,[{sourceId:' 009 ',destinationId:uid(20)}]);
 await panel.getByRole('button',{name:'Start another property import'}).click();const tooMany='sourceId,customerId,addressLine1,city,stateCode,postalCode\n'+Array.from({length:101},(_,i)=>`id${i}, 001 ,1 Lane,Austin,TX,00123`).join('\n')+'\n';
 await panel.getByLabel('Choose property CSV for crosswalk import').setInputFiles({name:'large.csv',mimeType:'text/csv',buffer:Buffer.from(tooMany)});await panel.getByText('Choose a CSV containing 1 to 100 property rows.',{exact:true}).waitFor();
 await panel.getByLabel('Choose property CSV for crosswalk import').setInputFiles({name:'properties.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
 const wrong={...crosswalk,entityId:uid(99)};await panel.getByLabel('Choose customer crosswalk JSON for property import').setInputFiles({name:'wrong.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(wrong))});await panel.getByText('The customer crosswalk could not be verified.',{exact:true}).waitFor();
 await panel.getByLabel('Choose customer crosswalk JSON for property import').setInputFiles({name:'customers.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(crosswalk))});
 const missing=csv.replace(' 001 ,1 Synthetic Lane','UNKNOWN,1 Synthetic Lane');await panel.getByLabel('Choose property CSV for crosswalk import').setInputFiles({name:'missing.csv',mimeType:'text/csv',buffer:Buffer.from(missing)});await panel.getByText('No customer mapping was found.',{exact:false}).waitFor();
 const oversized='sourceId,customerId,addressLine1,city,stateCode,postalCode\n'+Array.from({length:100},(_,i)=>`${String(i).padStart(3,'0')}${'\x01'.repeat(509)}, 001 ,1 Lane,Austin,TX,00123`).join('\n')+'\n';
 await panel.getByLabel('Choose property CSV for crosswalk import').setInputFiles({name:'oversized.csv',mimeType:'text/csv',buffer:Buffer.from(oversized)});await panel.getByText('This batch is too large to submit safely. Use a smaller CSV.',{exact:true}).waitFor();
 assert.equal(importCalls.length,2);identity.grants.push('claims:read');await page.getByRole('button',{name:'Refresh workspace'}).click();await panel.getByRole('heading',{name:'Import properties using customer crosswalk'}).waitFor();assert.equal(await panel.getByText('Property CSV:',{exact:false}).count(),0);
 assert.deepEqual(errors,[]);await context.close();console.log('PASS reviewed property import, exact retry, private crosswalk and access/scope/input safeguards');
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
