import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';

// The fixture is entirely synthetic and refuses actual database requests.
const origin='http://127.0.0.1:8820', root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('No database access allowed');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8820});
const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`,digest='a'.repeat(64),branch=uid(4);
let browser;const errors=[];
async function setup(grants,{failCall=1}={}){
 const identity={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[branch],grants},calls=[];
 const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true}),page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session')return route.fulfill({status:200,json:{context:identity,csrfToken:'synthetic-csrf'}});
  if(u.pathname==='/health')return route.fulfill({status:200,json:{service:'roof-operational-api',status:'ok',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic company'}],branches:[{id:branch,name:'Main'}]}});
  if(u.pathname==='/v1/workspace-catalog/customers')return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:digest,records:[{id:uid(10),tenantId:identity.tenantId,entityId:identity.entityId,revision:1,displayName:'=Unsafe synthetic'}],nextCursor:null}});
  if(u.pathname==='/v1/workspace-catalog/check'){const body=req.postDataJSON();return route.fulfill({status:200,json:{scope:identity,fingerprints:Object.fromEntries(body.kinds.map(k=>[k,digest]))}});}
  if(u.pathname==='/v1/bulk/import'){
   assert.equal(req.headers()['x-csrf-token'],'synthetic-csrf');const body=req.postDataJSON();calls.push(body);
   if(calls.length===failCall)return route.fulfill({status:503,json:{message:'Synthetic temporary failure'}});
   return route.fulfill({status:200,json:{kind:body.kind,chunkIndex:body.chunkIndex,accepted:body.rows.length,replayed:calls.length===failCall+1}});
  }
  if(u.pathname.startsWith('/v1/'))throw Error('Unexpected protected route '+u.pathname);
  return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('button',{name:'Import & export',exact:true}).click();await page.getByRole('heading',{name:'Import & export',exact:true}).waitFor();return {context,page,calls};
}
async function download(page,label){const pending=page.waitForEvent('download');await page.getByRole('button',{name:label,exact:true}).click();const file=await pending,temp=path.join(os.tmpdir(),'roofus-synthetic-'+randomUUID());try{await file.saveAs(temp);return await fs.readFile(temp,'utf8');}finally{await fs.unlink(temp).catch(()=>{});}}
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const denied=await setup(['scope:read','customers:read']);assert.equal(await denied.page.getByLabel('Choose CSV file').count(),0);await denied.context.close();console.log('PASS read-only access cannot import');
 const active=await setup(['scope:read','customers:read','customers:create']);
 const csv=await download(active.page,'Download spreadsheet CSV');assert.match(csv,/'=Unsafe synthetic/);
 const json=JSON.parse(await download(active.page,'Download exact JSON'));assert.equal(json.records[0].displayName,'=Unsafe synthetic');console.log('PASS CSV guards spreadsheet formulas and JSON preserves exact data');
 await active.page.getByLabel('Choose CSV file').setInputFiles({name:'customers.csv',mimeType:'text/csv',buffer:Buffer.from('displayName\nAlice\nBob\n')});
 await active.page.getByText('Basic format checks passed for 2 rows.',{exact:false}).waitFor();await active.page.getByText('Alice',{exact:true}).waitFor();
 assert.equal(await active.page.getByRole('button',{name:'Import reviewed records'}).isDisabled(),true);assert.equal(active.calls.length,0);
 await active.page.getByRole('checkbox',{name:'I reviewed the column choices and understand that new records will be created.'}).check();await active.page.getByRole('button',{name:'Import reviewed records'}).click();
 await active.page.getByText('Synthetic temporary failure',{exact:false}).waitFor();assert.equal(active.calls.length,1);
 await active.page.getByRole('button',{name:'Resume import'}).click();await active.page.getByText('Import complete. Refresh the workspace to see the current records.').waitFor();
 assert.equal(active.calls.length,2);assert.deepEqual(active.calls[0],active.calls[1]);assert.deepEqual(active.calls[0].rows,[{displayName:'Alice'},{displayName:'Bob'}]);assert.match(active.calls[0].fileSha256,/^[0-9a-f]{64}$/);await active.context.close();
 console.log('PASS preview, confirmation, failed-batch retry and replay result');
 const partial=await setup(['scope:read','customers:read','customers:create'],{failCall:2});
 const multiRows=Array.from({length:201},(_,i)=>`Customer ${i+1}`);
 await partial.page.getByLabel('Choose CSV file').setInputFiles({name:'customers.csv',mimeType:'text/csv',buffer:Buffer.from('displayName\n'+multiRows.join('\n')+'\n')});
 await partial.page.getByText('Basic format checks passed for 201 rows.',{exact:false}).waitFor();
 await partial.page.getByRole('checkbox',{name:'I reviewed the column choices and understand that new records will be created.'}).check();
 await partial.page.getByRole('button',{name:'Import reviewed records'}).click();
 await partial.page.getByText('Synthetic temporary failure',{exact:false}).waitFor();
 await partial.page.getByText('Confirmed 100 of 201 rows',{exact:false}).waitFor();
 assert.equal(partial.calls.length,2);assert.equal(partial.calls[0].rows.length,100);assert.equal(partial.calls[1].rows.length,100);
 assert.deepEqual(partial.calls[0].rows.map(r=>r.displayName),multiRows.slice(0,100));assert.deepEqual(partial.calls[1].rows.map(r=>r.displayName),multiRows.slice(100,200));
 await partial.page.getByRole('button',{name:'Resume import'}).click();await partial.page.getByText('Import complete. Refresh the workspace to see the current records.').waitFor();
 assert.equal(partial.calls.length,4);assert.deepEqual(partial.calls[1],partial.calls[2]);assert.equal(partial.calls[2].chunkIndex,1);assert.equal(partial.calls[3].chunkIndex,2);assert.deepEqual(partial.calls[3].rows,[{displayName:'Customer 201'}]);
 await partial.page.getByText('Confirmed 201 of 201 rows (100 previously saved).',{exact:true}).waitFor();await partial.context.close();
 console.log('PASS partial multi-batch progress and retry without resending committed batch');assert.deepEqual(errors,[]);
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
