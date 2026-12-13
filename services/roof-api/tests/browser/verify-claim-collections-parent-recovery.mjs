// Exercise the production-mounted claims UI and ProtectedWorkspace 401/403 behavior.
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import {build} from 'esbuild';
import {mockCatalogPage,mockCatalogCheck} from './catalog-fixture.mjs';

const root=path.resolve('../..');
const compiled=await build({absWorkingDir:root,bundle:true,write:false,format:'esm',platform:'browser',jsx:'automatic',loader:{'.css':'empty'},stdin:{contents:"import React from 'react';import{createRoot}from'react-dom/client';import Workspace from './src/ProtectedWorkspace.jsx';createRoot(document.getElementById('root')).render(<Workspace/>);",resolveDir:root,loader:'jsx'}});
const server=http.createServer((req,res)=>{if(req.url==='/fixture.js'){res.writeHead(200,{'content-type':'text/javascript'});return res.end(compiled.outputFiles[0].contents);}if(req.url==='/workspace'){res.writeHead(200,{'content-type':'text/html'});return res.end('<div id="root"></div><script type="module" src="/fixture.js"></script>');}res.writeHead(404);res.end();});
await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));const origin=`http://127.0.0.1:${server.address().port}`;
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
const uid=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`,branch=uid(3),job={id:uid(4),branchId:branch,customerId:uid(5),propertyId:uid(6),revision:1,name:'Test job',number:'TEST',state:'draft'};
const claim={id:uid(7),jobId:job.id,branchId:branch,revision:1,source:{branchId:branch,customerId:job.customerId,propertyId:job.propertyId,revision:1},data:{carrier:'Carrier',claimReference:'REF',lossDate:'2026-01-01',status:'reported',notes:'',adjusterName:'',adjusterContact:''}};
const grants=['scope:read','jobs:read','claims:read','claims:write','claim-collections:read','claim-collections:write'];
const original={subject:uid(1),tenantId:uid(2),entityId:uid(10),branchIds:[branch],grants};
async function scenario(failure){
 const context=await browser.newContext(),page=await context.newPage(),errors=[];page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
 let identity={...original,grants:grants.filter(g=>!g.startsWith('claim-collections:'))},nextFailure=0,record=null,firstPayload=null,collectionRequests=0;const keys=[];
 await page.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session'){if(nextFailure){const status=nextFailure;nextFailure=0;return route.fulfill({status,json:{message:'Session changed'}});}return route.fulfill({status:200,json:{context:identity,csrfToken:'synthetic'}});}
  if(u.pathname==='/health')return route.fulfill({status:200,json:{service:'roof-operational-api',status:'ok',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic'}],branches:[{id:branch,name:'Main'}]}});
  if(u.pathname==='/v1/workspace-catalog/check')return route.fulfill({status:200,json:mockCatalogCheck(req.postDataJSON().kinds,identity)});
  if(u.pathname.startsWith('/v1/workspace-catalog/'))return route.fulfill({status:200,json:mockCatalogPage(u,u.pathname.endsWith('/jobs')?[job]:[],identity)});
  if(u.pathname==='/v1/claims')return route.fulfill({status:200,json:{records:[claim],nextCursor:null}});
  if(u.pathname==='/v1/claims/'+claim.id+'/versions')return route.fulfill({status:200,json:{records:[],nextVersion:null}});
  if(u.pathname==='/v1/claims/'+claim.id)return route.fulfill({status:200,json:claim});
  if(u.pathname.startsWith('/v1/claim-collection-observations'))collectionRequests++;
  if(u.pathname==='/v1/claim-collection-observations'&&req.method()==='POST'){
   const key=req.headers()['idempotency-key'],body=req.postDataJSON();keys.push(key);
   if(firstPayload&&JSON.stringify(firstPayload)!==JSON.stringify(body))return route.fulfill({status:409,json:{message:'Different request'}});
   if(!record){firstPayload=body;record={id:uid(8),tenantId:identity.tenantId,entityId:identity.entityId,claimId:claim.id,jobId:job.id,branchId:branch,revision:1,source:{claimVersionId:uid(9),claimRevision:1,claimSnapshot:{id:claim.id,jobId:job.id,branchId:branch,revision:1},jobId:job.id,branchId:branch},data:body.data,sourceStale:false};nextFailure=failure;}
   return route.fulfill({status:200,json:{record,sourceStale:false}});
  }
  if(u.pathname==='/v1/claim-collection-observations')return route.fulfill({status:200,json:{items:record&&identity.subject===original.subject?[record]:[],nextCursor:null}});
  if(record&&u.pathname===`/v1/claim-collection-observations/${record.id}/versions`)return route.fulfill({status:200,json:{versions:[{number:1,action:'create',snapshot:record}],nextVersion:null}});
  if(record&&u.pathname===`/v1/claim-collection-observations/${record.id}`)return route.fulfill({status:200,json:record});
  if(u.pathname.startsWith('/v1/'))return route.fulfill({status:200,json:{records:[],nextCursor:null}});
  return route.continue();
 });
 async function openClaim(){await page.getByRole('button',{name:'Insurance claims',exact:true}).waitFor();if(!await page.getByRole('button',{name:'Open claim',exact:true}).isVisible())await page.getByRole('button',{name:'Insurance claims',exact:true}).click();await page.getByRole('button',{name:'Open claim',exact:true}).click();return page.getByRole('region',{name:'Reported collection observations'});}
 await page.goto(origin+'/workspace');await openClaim();await page.getByRole('heading',{name:'Carrier · REF',exact:true}).waitFor();
 assert.equal(await page.getByRole('region',{name:'Reported collection observations'}).count(),0,'sessions without collection access must not mount the panel');
 assert.equal(collectionRequests,0,'sessions without collection access must not issue collection requests');
 identity={...original,grants:grants.filter(g=>g!=='claim-collections:write')};await page.reload();let panel=await openClaim();
 await panel.getByText('No collection observations recorded for this claim.',{exact:true}).waitFor();
 assert.equal(await panel.getByRole('button',{name:'New collection observation'}).count(),0,'read-only members cannot create observations');
 identity=original;await page.reload();panel=await openClaim();await panel.getByRole('button',{name:'New collection observation'}).click();await page.getByLabel('Collection observation title').fill('Private observation');await page.getByLabel('Collection amount reported').fill('123.45');await page.getByRole('button',{name:'Save observation',exact:true}).click();
 if(failure===401){await page.getByRole('heading',{name:'Your session has ended'}).waitFor();await page.reload();}else await page.getByRole('button',{name:'Open claim',exact:true}).waitFor();
 panel=await openClaim();await panel.getByText('A prior save may have completed.',{exact:false}).waitFor();assert.equal(await panel.getByRole('button',{name:'New collection observation'}).count(),0);
 const stored=await page.evaluate(()=>JSON.stringify(Object.entries(sessionStorage)));for(const secret of ['Private observation','123.45',original.subject,claim.id])assert.equal(stored.includes(secret),false);
 if(failure===403){
  identity={...original,subject:uid(20)};await page.reload();panel=await openClaim();await panel.getByRole('button',{name:'New collection observation'}).waitFor();assert.equal(await panel.getByText('A prior save may have completed.',{exact:false}).count(),0,'another member must not see the prior marker');assert.equal(await panel.getByText('Private observation',{exact:true}).count(),0);
  identity=original;await page.reload();panel=await openClaim();await panel.getByText('A prior save may have completed.',{exact:false}).waitFor();
  const entry=await page.evaluate(()=>Object.entries(sessionStorage).find(([key])=>key.startsWith('roofus:collection-pending:')));assert.ok(entry);
  await page.evaluate(([key])=>sessionStorage.setItem(key,'{"format":"tampered"}'),entry);await panel.getByRole('button',{name:'Refresh observations'}).click();await panel.getByRole('alert').waitFor();assert.equal(await panel.getByRole('button',{name:'New collection observation'}).count(),0,'tampered marker must fail closed');
  await page.evaluate(([key,value])=>sessionStorage.setItem(key,value),entry);await panel.getByRole('button',{name:'Refresh observations'}).click();await panel.getByText('A prior save may have completed.',{exact:false}).waitFor();
  await page.evaluate(()=>{window.__testStorageDesc=Object.getOwnPropertyDescriptor(window,'sessionStorage');Object.defineProperty(window,'sessionStorage',{configurable:true,get(){throw Error('blocked');}});});await panel.getByRole('button',{name:'Refresh observations'}).click();await panel.getByRole('alert').waitFor();assert.equal(await panel.getByRole('button',{name:'New collection observation'}).count(),0,'blocked storage must fail closed');
  await page.evaluate(()=>{if(window.__testStorageDesc)Object.defineProperty(window,'sessionStorage',window.__testStorageDesc);else delete window.sessionStorage;});await panel.getByRole('button',{name:'Refresh observations'}).click();await panel.getByText('A prior save may have completed.',{exact:false}).waitFor();
 }
 await panel.getByLabel('I have inspected the current observations.').check();await panel.getByRole('button',{name:'Retry prior observation save'}).click();await page.getByLabel('Collection observation title').fill('Private observation');await page.getByLabel('Collection amount reported').fill('123.45');await page.getByRole('button',{name:'Save observation',exact:true}).click();
 await page.getByText('Private observation',{exact:true}).first().waitFor();assert.equal(keys.length,2);assert.equal(keys[0],keys[1]);assert.deepEqual(errors,[]);await context.close();
}
try{await scenario(403);await scenario(401);console.log('PASS actual workspace unmount after 401/403 retains opaque same-tab retry identity');}finally{await browser.close();await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}
