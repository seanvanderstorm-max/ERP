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
const crosswalk={format:'roofus-source-crosswalk-v1',kind:'customers',fileSha256:'f'.repeat(64),tenantId:identity.tenantId,entityId:identity.entityId,mappings:[{sourceId:' 001 ',destinationId:uid(10)}]};
const propertyCrosswalk={format:'roofus-source-crosswalk-v1',kind:'properties',fileSha256:'e'.repeat(64),tenantId:identity.tenantId,entityId:identity.entityId,mappings:[{sourceId:' 020 ',destinationId:uid(20)}]};
const csv='sourceId,branchId,customerId,propertyId,number,name\n'+Array.from({length:201},(_,i)=>`id${i},${uid(4)}, 001 , 020 ,J-${i},Roof ${i}`).join('\n')+'\n';
const input={name:'jobs.csv',mimeType:'text/csv',buffer:Buffer.from(csv)},cross={name:'customers.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(crosswalk))},propertyCross={name:'properties.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(propertyCrosswalk))};
const receipts=new Map(),calls=[];let browser,changed=false,lost=false,sessions=0;const errors=[];
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true}),page=await context.newPage();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.origin!==origin)return route.abort();
  if(url.pathname==='/auth/session'){sessions++;return route.fulfill({status:200,json:{context:identity,csrfToken:'synthetic-csrf'}});}
  if(url.pathname==='/health')return route.fulfill({status:200,json:{service:'roof-operational-api',status:'ok',scannerConfigured:false,realDataReady:false}});
  if(url.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic company'}],branches:[{id:identity.branchIds[0],name:'Main'}]}});
  if(url.pathname==='/v1/workspace-catalog/customers')return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:'a'.repeat(64),records:[{id:uid(10),tenantId:identity.tenantId,entityId:identity.entityId,revision:1,disabledAt:null}],nextCursor:null}});
  if(url.pathname==='/v1/workspace-catalog/properties')return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:'b'.repeat(64),records:[{id:uid(20),tenantId:identity.tenantId,entityId:identity.entityId,revision:1,customerId:uid(10)}],nextCursor:null}});
  if(url.pathname==='/v1/workspace-catalog/jobs')return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:'d'.repeat(64),records:Array.from({length:201},(_,i)=>({id:uid(100+i),tenantId:identity.tenantId,entityId:identity.entityId,revision:1,branchId:uid(4),customerId:uid(10),propertyId:uid(20),state:'draft'})),nextCursor:null}});
  if(url.pathname==='/v1/workspace-catalog/check'){const body=req.postDataJSON();return route.fulfill({status:200,json:{scope:identity,fingerprints:Object.fromEntries(body.kinds.map(k=>[k,(k==='customers'?(changed?'c':'a'):k==='properties'?'b':'d').repeat(64)]))}});}
  if(url.pathname==='/v1/bulk/import-planned-jobs'){
   assert.equal(req.headers()['x-csrf-token'],'synthetic-csrf');const body=req.postDataJSON();calls.push(body);
   const previous=receipts.get(body.chunkIndex);if(previous)assert.deepEqual(body,previous.body);
   const mappings=previous?.mappings??body.rows.map(r=>({sourceId:r.sourceId,destinationId:uid(100+Number(r.sourceId.slice(2)))}));
   if(!previous)receipts.set(body.chunkIndex,{body,mappings});
   if(body.chunkIndex===1&&!lost){lost=true;return route.fulfill({status:503,json:{message:'Synthetic lost response'}});}
   return route.fulfill({status:200,json:{kind:'jobs',chunkIndex:body.chunkIndex,accepted:body.rows.length,replayed:!!previous,mappings}});
  }
  if(url.pathname.startsWith('/v1/'))throw Error('Unexpected protected request '+url.pathname);return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('button',{name:'Import & export',exact:true}).click();
 const panel=page.getByRole('region',{name:'Import larger draft job files'});
 async function selectFiles(jobFile){await panel.getByLabel('Choose job CSV for larger import').setInputFiles(jobFile);await panel.getByText(`Job CSV: ${jobFile.name}`,{exact:false}).waitFor();await panel.getByLabel('Choose customer crosswalk JSON for larger job import').setInputFiles(cross);await panel.getByText('Customer crosswalk: customers.json.',{exact:true}).waitFor();await panel.getByLabel('Choose property crosswalk JSON for larger job import').setInputFiles(propertyCross);await panel.getByText('Property crosswalk: properties.json.',{exact:true}).waitFor();}
 async function selectAndReview(){await selectFiles(input);await panel.getByRole('button',{name:'Review larger draft job import'}).click();await panel.getByText('Checked 201 job rows in 3 batches.',{exact:false}).waitFor();await panel.getByRole('checkbox',{name:'I reviewed these links and understand batches create new draft jobs.'}).check();}
 await panel.getByRole('button',{name:'Show available RoofUs branches'}).click();await panel.getByText(uid(4),{exact:true}).waitFor();await selectAndReview();assert.equal(calls.length,0);assert.equal(await panel.getByRole('button',{name:'Download larger job crosswalk JSON'}).count(),0);
 await panel.getByRole('button',{name:'Next job preview page'}).click();await panel.getByText('Page 2 of 3',{exact:true}).waitFor();await panel.getByRole('button',{name:'Previous job preview page'}).click();
 let before=sessions;await panel.getByRole('button',{name:'Save larger draft job import'}).click();await panel.getByText('Synthetic lost response',{exact:false}).waitFor();assert.equal(calls.length,2);assert.equal(sessions-before,2);await panel.getByText('Confirmed 100 of 201 rows',{exact:false}).waitFor();
 assert.equal(await panel.getByRole('button',{name:'Download larger job crosswalk JSON'}).count(),0);changed=true;before=calls.length;await panel.getByRole('button',{name:'Resume larger job import'}).click();await panel.getByRole('alert').waitFor();assert.equal(calls.length,before);
 changed=false;before=sessions;await panel.getByRole('button',{name:'Resume larger job import'}).click();await panel.getByText('Job import complete: 201 rows confirmed.',{exact:true}).waitFor();assert.equal(sessions-before,2);assert.equal(calls.length,4);assert.deepEqual(calls[1],calls[2]);assert.deepEqual(calls.map(x=>x.chunkIndex),[0,1,1,2]);
 let pending=page.waitForEvent('download');await panel.getByRole('button',{name:'Download larger job crosswalk JSON'}).click();let stream=await (await pending).createReadStream(),parts=[];for await(const part of stream)parts.push(part);let report=JSON.parse(Buffer.concat(parts).toString('utf8'));assert.equal(report.mappings.length,201);assert.equal(report.mappings[200].sourceId,'id200');
 await panel.getByRole('button',{name:'Start another larger job import'}).click();await selectAndReview();await panel.getByRole('button',{name:'Save larger draft job import'}).click();await panel.getByText('Job import complete: 201 rows confirmed.',{exact:true}).waitFor();assert.deepEqual(calls.slice(4).map(x=>x.chunkIndex),[0,1,2]);
 pending=page.waitForEvent('download');await panel.getByRole('button',{name:'Download larger job crosswalk JSON'}).click();stream=await (await pending).createReadStream();parts=[];for await(const part of stream)parts.push(part);report=JSON.parse(Buffer.concat(parts).toString('utf8'));assert.equal(report.mappings.length,201);
 await panel.getByRole('button',{name:'Start another larger job import'}).click();const duplicate=csv.replace('id200,','id0,');await selectFiles({name:'duplicate.csv',mimeType:'text/csv',buffer:Buffer.from(duplicate)});await panel.getByText('Source ID is repeated in this file.',{exact:false}).waitFor();assert.equal(await panel.getByRole('button',{name:'Review larger draft job import'}).isDisabled(),true);assert.equal(calls.length,7);
 identity.grants.push('claims:read');await page.getByRole('button',{name:'Refresh workspace'}).click();await panel.getByRole('heading',{name:'Import larger draft job files'}).waitFor();assert.equal(await panel.getByText('Job CSV:',{exact:false}).count(),0);
 assert.deepEqual(errors,[]);await context.close();console.log('PASS 201 rows, lost response, catalog change, exact retry, reselect/replay, no premature download and scope reset');
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
