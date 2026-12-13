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
const crosswalk={format:'roofus-source-crosswalk-v1',kind:'customers',fileSha256:'f'.repeat(64),tenantId:identity.tenantId,entityId:identity.entityId,mappings:[{sourceId:' 001 ',destinationId:uid(10)}]};
const csv='sourceId,customerId,addressLine1,city,stateCode,postalCode\n'+Array.from({length:201},(_,i)=>`id${i}, 001 ,${i} Main,Austin,TX,00123`).join('\n')+'\n';
const input={name:'properties.csv',mimeType:'text/csv',buffer:Buffer.from(csv)},cross={name:'customers.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(crosswalk))};
const receipts=new Map(),calls=[];let browser,changed=false,lost=false,sessions=0;const errors=[];
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true}),page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.origin!==origin)return route.abort();
  if(url.pathname==='/auth/session'){sessions++;return route.fulfill({status:200,json:{context:identity,csrfToken:'synthetic-csrf'}});}
  if(url.pathname==='/health')return route.fulfill({status:200,json:{service:'roof-operational-api',status:'ok',scannerConfigured:false,realDataReady:false}});
  if(url.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic company'}],branches:[{id:identity.branchIds[0],name:'Main'}]}});
  if(url.pathname==='/v1/workspace-catalog/customers')return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:'a'.repeat(64),records:[{id:uid(10),tenantId:identity.tenantId,entityId:identity.entityId,revision:1,disabledAt:null}],nextCursor:null}});
  if(url.pathname==='/v1/workspace-catalog/properties')return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:'b'.repeat(64),records:Array.from({length:201},(_,i)=>({id:uid(20+i),tenantId:identity.tenantId,entityId:identity.entityId,revision:1,customerId:uid(10)})),nextCursor:null}});
  if(url.pathname==='/v1/workspace-catalog/check'){const body=req.postDataJSON();return route.fulfill({status:200,json:{scope:identity,fingerprints:Object.fromEntries(body.kinds.map(k=>[k,(k==='customers'?(changed?'c':'a'):'b').repeat(64)]))}});}
  if(url.pathname==='/v1/bulk/import-planned-properties'){
   assert.equal(req.headers()['x-csrf-token'],'synthetic-csrf');const body=req.postDataJSON();calls.push(body);
   const previous=receipts.get(body.chunkIndex);if(previous)assert.deepEqual(body,previous.body);
   const mappings=previous?.mappings??body.rows.map(r=>({sourceId:r.sourceId,destinationId:uid(20+Number(r.sourceId.slice(2)))}));
   if(!previous)receipts.set(body.chunkIndex,{body,mappings});
   if(body.chunkIndex===1&&!lost){lost=true;return route.fulfill({status:503,json:{message:'Synthetic lost response'}});}
   return route.fulfill({status:200,json:{kind:'properties',chunkIndex:body.chunkIndex,accepted:body.rows.length,replayed:!!previous,mappings}});
  }
  if(url.pathname.startsWith('/v1/'))throw Error('Unexpected protected request '+url.pathname);return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('button',{name:'Import & export',exact:true}).click();
 const panel=page.getByRole('region',{name:'Import larger property files'});
 async function selectAndReview(){await panel.getByLabel('Choose property CSV for larger import').setInputFiles(input);await panel.getByText('Property CSV: properties.csv',{exact:false}).waitFor();await panel.getByLabel('Choose customer crosswalk JSON for larger import').setInputFiles(cross);await panel.getByRole('button',{name:'Review larger property import'}).click();await panel.getByText('Checked 201 rows in 3 batches.',{exact:false}).waitFor();await panel.getByRole('checkbox',{name:'I reviewed these links and understand batches create new property records.'}).check();}
 await selectAndReview();assert.equal(calls.length,0);assert.equal(await panel.getByRole('button',{name:'Download larger property crosswalk JSON'}).count(),0);
 await panel.getByRole('button',{name:'Next preview page'}).click();await panel.getByText('Page 2 of 3',{exact:true}).waitFor();await panel.getByRole('button',{name:'Previous preview page'}).click();
 let before=sessions;await panel.getByRole('button',{name:'Save larger property import'}).click();await panel.getByText('Synthetic lost response',{exact:false}).waitFor();assert.equal(calls.length,2);assert.equal(sessions-before,2);await panel.getByText('Confirmed 100 of 201 rows',{exact:false}).waitFor();
 assert.equal(await panel.getByRole('button',{name:'Download larger property crosswalk JSON'}).count(),0);changed=true;before=calls.length;await panel.getByRole('button',{name:'Resume larger property import'}).click();await panel.getByRole('alert').waitFor();assert.equal(calls.length,before);
 changed=false;before=sessions;await panel.getByRole('button',{name:'Resume larger property import'}).click();await panel.getByText('Property import complete: 201 rows confirmed.',{exact:true}).waitFor();assert.equal(sessions-before,2);assert.equal(calls.length,4);assert.deepEqual(calls[1],calls[2]);assert.deepEqual(calls.map(x=>x.chunkIndex),[0,1,1,2]);
 let pending=page.waitForEvent('download');await panel.getByRole('button',{name:'Download larger property crosswalk JSON'}).click();let stream=await (await pending).createReadStream(),parts=[];for await(const part of stream)parts.push(part);let report=JSON.parse(Buffer.concat(parts).toString('utf8'));assert.equal(report.mappings.length,201);assert.equal(report.mappings[200].sourceId,'id200');
 await panel.getByRole('button',{name:'Start another larger property import'}).click();await selectAndReview();await panel.getByRole('button',{name:'Save larger property import'}).click();await panel.getByText('Property import complete: 201 rows confirmed.',{exact:true}).waitFor();assert.deepEqual(calls.slice(4).map(x=>x.chunkIndex),[0,1,2]);
 pending=page.waitForEvent('download');await panel.getByRole('button',{name:'Download larger property crosswalk JSON'}).click();stream=await (await pending).createReadStream();parts=[];for await(const part of stream)parts.push(part);report=JSON.parse(Buffer.concat(parts).toString('utf8'));assert.equal(report.mappings.length,201);
 await panel.getByRole('button',{name:'Start another larger property import'}).click();const duplicate=csv.replace('id200,','id0,');await panel.getByLabel('Choose property CSV for larger import').setInputFiles({name:'duplicate.csv',mimeType:'text/csv',buffer:Buffer.from(duplicate)});await panel.getByText('Property CSV: duplicate.csv',{exact:false}).waitFor();await panel.getByLabel('Choose customer crosswalk JSON for larger import').setInputFiles(cross);await panel.getByText('Source ID is repeated in this file.',{exact:false}).waitFor();assert.equal(await panel.getByRole('button',{name:'Review larger property import'}).isDisabled(),true);assert.equal(calls.length,7);
 identity.grants.push('claims:read');await page.getByRole('button',{name:'Refresh workspace'}).click();await panel.getByRole('heading',{name:'Import larger property files'}).waitFor();assert.equal(await panel.getByText('Property CSV:',{exact:false}).count(),0);
 assert.deepEqual(errors,[]);await context.close();console.log('PASS 201 rows, lost response, catalog change, exact retry, reselect/replay, no premature download and scope reset');
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
