import assert from 'node:assert/strict';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
const origin='http://127.0.0.1:8827',root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('Unexpected database access');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8827});
const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`;
const identity={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[uid(4)],grants:['scope:read','customers:read','customers:create']},errors=[];
let browser,requests=0;
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const context=await browser.newContext({acceptDownloads:true}),page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session')return route.fulfill({status:200,json:{context:identity,csrfToken:'synthetic-csrf'}});
  if(u.pathname==='/health')return route.fulfill({status:200,json:{service:'roof-operational-api',status:'ok',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic'}],branches:[{id:identity.branchIds[0],name:'Main'}]}});
  if(u.pathname==='/v1/workspace-catalog/customers'){requests++;return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:'a'.repeat(64),records:[],nextCursor:null}});}
  if(u.pathname==='/v1/workspace-catalog/check'){requests++;return route.fulfill({status:200,json:{scope:identity,fingerprints:{customers:'a'.repeat(64)}}});}
  if(u.pathname.startsWith('/v1/')){requests++;throw Error('Unexpected protected request '+u.pathname);}return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('button',{name:'Import & export',exact:true}).click();
 const csv=page.getByLabel('Choose CSV file'),preset=page.getByLabel('Choose mapping preset'),column=page.getByLabel('Column for Customer name');
 await csv.setInputFiles({name:'first.csv',mimeType:'text/csv',buffer:Buffer.from('sourceId,name\nPRIVATE_ID,PRIVATE_NAME\n')});
 await column.selectOption('1');await page.getByRole('checkbox',{name:'Save a source-to-RoofUs ID crosswalk for this import'}).check();
 const before=requests,wait=page.waitForEvent('download');await page.getByRole('button',{name:'Download column mapping preset'}).click();const file=await wait;
 let text='';for await(const chunk of await file.createReadStream())text+=chunk.toString();
 assert.equal(file.suggestedFilename(),'roofus-customers-column-mapping.json');assert.doesNotMatch(text,/PRIVATE_ID|PRIVATE_NAME/);const value=JSON.parse(text);assert.deepEqual(value.headers,['sourceId','name']);assert.equal(value.mapping.displayName,1);
 await page.getByRole('checkbox',{name:'I reviewed the column choices and understand that new records will be created.'}).check();
 await column.selectOption('');assert.equal(await page.getByRole('checkbox',{name:'I reviewed the column choices and understand that new records will be created.'}).count(),0);
 await preset.setInputFiles({name:'preset.json',mimeType:'application/json',buffer:Buffer.from(text)});
 await page.waitForFunction(()=>document.querySelector('[aria-label="Column for Customer name"]').value==='1');
 assert.equal(await column.inputValue(),'1');assert.equal(await page.getByRole('checkbox',{name:'I reviewed the column choices and understand that new records will be created.'}).isChecked(),false);
 await csv.setInputFiles({name:'different.csv',mimeType:'text/csv',buffer:Buffer.from('name,sourceId\nAlice,001\n')});
 await page.getByText('different.csv',{exact:false}).waitFor();const original=await column.inputValue();
 await preset.setInputFiles({name:'preset.json',mimeType:'application/json',buffer:Buffer.from(text)});await page.getByText('The mapping preset is invalid or does not match this record type and CSV header.').waitFor();assert.equal(await column.inputValue(),original);
 await preset.setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{"__proto__":{"polluted":true}}')});await page.getByText('The mapping preset is invalid or does not match this record type and CSV header.').waitFor();assert.equal(await column.inputValue(),original);
 await preset.setInputFiles({name:'large.json',mimeType:'application/json',buffer:Buffer.alloc(256*1024+1,32)});await page.getByText('Choose a mapping preset JSON no larger than 256 KiB.').waitFor();assert.equal(await column.inputValue(),original);
 await csv.setInputFiles({name:'again.csv',mimeType:'text/csv',buffer:Buffer.from('sourceId,name\n001,Alice\n')});await page.getByText('again.csv',{exact:false}).waitFor();
 await page.evaluate(()=>{const orig=File.prototype.arrayBuffer;File.prototype.arrayBuffer=function(){return new Promise(resolve=>{window.__releasePreset=()=>resolve(orig.call(this));});};});
 await preset.setInputFiles({name:'preset.json',mimeType:'application/json',buffer:Buffer.from(text)});await page.waitForFunction(()=>typeof window.__releasePreset==='function');assert.equal(await csv.isDisabled(),true);assert.equal(await column.isDisabled(),true);await page.evaluate(()=>window.__releasePreset());
 await page.waitForFunction(()=>!document.querySelector('[aria-label="Choose CSV file"]').disabled);assert.equal(await column.inputValue(),'1');assert.equal(requests,before);assert.deepEqual(errors,[]);
 await context.close();console.log('PASS mapping preset round trip, strict mismatch, pending read lock, reset and no requests');
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
