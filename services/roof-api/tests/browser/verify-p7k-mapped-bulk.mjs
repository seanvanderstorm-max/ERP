import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';

// No database or live accounts: all protected responses are synthetic.
const origin='http://127.0.0.1:8820',root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('No database access allowed');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8820});
const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`,identity={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[uid(4)],grants:['scope:read','customers:read','customers:create']},calls=[],errors=[],catalog=new Map();let browser,disableTarget=false;
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true}),page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session')return route.fulfill({status:200,json:{context:identity,csrfToken:'synthetic-csrf'}});
  if(u.pathname==='/health')return route.fulfill({status:200,json:{service:'roof-operational-api',status:'ok',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic company'}],branches:[{id:identity.branchIds[0],name:'Main'}]}});
  if(u.pathname==='/v1/workspace-catalog/customers')return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:'a'.repeat(64),records:[...catalog.values()].map(r=>({...r,disabledAt:disableTarget&&r.id===uid(1000)?'2026-01-01T00:00:00Z':null})).sort((a,b)=>a.id.localeCompare(b.id)),nextCursor:null}});
  if(u.pathname==='/v1/workspace-catalog/check'){const body=req.postDataJSON();return route.fulfill({status:200,json:{scope:identity,fingerprints:Object.fromEntries(body.kinds.map(k=>[k,'a'.repeat(64)]))}});}
  if(u.pathname==='/v1/bulk/import-mapped'){
   assert.equal(req.headers()['x-csrf-token'],'synthetic-csrf');const body=req.postDataJSON();calls.push(body);
   if(calls.length===2)return route.fulfill({status:503,json:{message:'Synthetic temporary failure'}});
   const mappings=body.rows.map((r,i)=>({sourceId:r.sourceId,destinationId:uid(1000+body.chunkIndex*100+i)}));for(const item of mappings)catalog.set(item.destinationId,{id:item.destinationId,tenantId:identity.tenantId,entityId:identity.entityId,revision:1});
   return route.fulfill({status:200,json:{kind:body.kind,chunkIndex:body.chunkIndex,accepted:body.rows.length,replayed:calls.length===3,mappings}});
  }
  if(u.pathname.startsWith('/v1/'))throw Error('Unexpected protected route '+u.pathname);return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('button',{name:'Import & export',exact:true}).click();
 const ids=Array.from({length:201},(_,i)=>i===0?' 001 ':`SOURCE-${i}`),csv='sourceId,displayName\n'+ids.map((id,i)=>`${id},Customer ${i}`).join('\n')+'\n';
 await page.getByLabel('Choose CSV file').setInputFiles({name:'customers.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
 await page.getByText('Basic format checks passed for 201 rows.',{exact:false}).waitFor();await page.getByRole('checkbox',{name:'Save a source-to-RoofUs ID crosswalk for this import'}).check();
 await page.getByRole('checkbox',{name:'I reviewed the column choices and understand that new records will be created.'}).check();
 assert.equal(await page.getByRole('button',{name:'Download exact source crosswalk JSON'}).count(),0);await page.getByRole('button',{name:'Import reviewed records'}).click();
 await page.getByText('Synthetic temporary failure',{exact:false}).waitFor();await page.getByText('Confirmed 100 of 201 rows',{exact:false}).waitFor();
 assert.equal(calls.length,2);assert.equal(calls[0].rows[0].sourceId,' 001 ');assert.equal(calls[0].rows[0].record.displayName,'Customer 0');assert.equal(await page.getByRole('button',{name:'Download exact source crosswalk JSON'}).count(),0);
 await page.getByRole('button',{name:'Resume import'}).click();await page.getByText('Import complete. Refresh the workspace to see the current records.').waitFor();assert.equal(calls.length,4);assert.deepEqual(calls[1],calls[2]);
 disableTarget=true;await page.getByRole('button',{name:'Download exact source crosswalk JSON'}).click();await page.getByText('An imported record is no longer available.',{exact:false}).waitFor();disableTarget=false;
 const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Download exact source crosswalk JSON'}).click();const download=await pending,temp=path.join(os.tmpdir(),'roofus-p7k-'+randomUUID());
 try{await download.saveAs(temp);const result=JSON.parse(await fs.readFile(temp,'utf8'));assert.equal(result.format,'roofus-source-crosswalk-v1');assert.equal(result.mappings.length,201);assert.deepEqual(result.mappings.map(x=>x.sourceId),ids);assert.equal(result.mappings[0].destinationId,uid(1000));assert.equal(result.mappings[200].destinationId,uid(1200));}
 finally{await fs.unlink(temp).catch(()=>{});}assert.deepEqual(errors,[]);await context.close();console.log('PASS exact IDs, partial failure, replay and complete private JSON crosswalk');
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
