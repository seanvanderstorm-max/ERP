import assert from 'node:assert/strict';
import {mockCatalogPage,mockCatalogCheck} from './catalog-fixture.mjs';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';

// All business data and API responses are synthetic and intercepted.
const root=path.resolve('../..'),origin='http://127.0.0.1:8797';
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('No database allowed');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8797});
const branch='10000000-0000-4000-8000-000000000003',jobId='40000000-0000-4000-8000-000000000001',jobB='40000000-0000-4000-8000-000000000002',claimId='40000000-0000-4000-8000-000000000003',suppId='40000000-0000-4000-8000-000000000004';
const job={id:jobId,branchId:branch,customerId:'40000000-0000-4000-8000-000000000005',propertyId:'40000000-0000-4000-8000-000000000006',name:'Job Alpha',number:'ALPHA',revision:1,state:'draft'};
const claim={id:claimId,jobId,branchId:branch,revision:1,data:{carrier:'Synthetic carrier',claimReference:'CLAIM-ALPHA',lossDate:'2026-01-01',adjusterName:'',adjusterContact:'',status:'reported',notes:''}};
const identity={subject:'20000000-0000-4000-8000-000000000001',tenantId:'10000000-0000-4000-8000-000000000001',entityId:'10000000-0000-4000-8000-000000000002',branchIds:[branch]};
let browser;const errors=[];
async function open(grants){
 const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 let currentClaim=structuredClone(claim),record=null,history=[],lost=false,failDetail=false,conflict=true;const keys=[],requests=[],payloads=[];
 await page.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session')return route.fulfill({status:200,json:{context:{...identity,grants},csrfToken:'synthetic-csrf'}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic company'}],branches:[{id:branch,name:'Main'}]}});
  if(u.pathname==='/health')return route.fulfill({status:200,json:{status:'ok',service:'roof-operational-api',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/workspace-catalog/check')return route.fulfill({status:200,json:mockCatalogCheck(route.request().postDataJSON().kinds,{...identity,grants})});
  if(u.pathname.startsWith('/v1/workspace-catalog/')){const type=u.pathname.split('/').at(-1),rows=({jobs:[job,{...job,id:jobB,name:'Job Beta',number:'BETA'}]})[type]??[];return route.fulfill({status:200,json:mockCatalogPage(u,rows,{...identity,grants})});}
  if(u.pathname.startsWith('/v1/operating-records/'))return route.fulfill({status:200,json:{records:u.pathname.endsWith('/jobs')?[job,{...job,id:jobB,name:'Job Beta',number:'BETA'}]:[],nextCursor:null}});
  if(u.pathname.startsWith('/v1/claims')){
   if(u.pathname.endsWith('/versions'))return route.fulfill({status:200,json:{records:[],nextVersion:null}});
   if(u.pathname==='/v1/claims')return u.searchParams.get('jobId')===jobB?route.fulfill({status:503,json:{message:'Synthetic job B outage'}}):route.fulfill({status:200,json:{records:[currentClaim],nextCursor:null}});
   return route.fulfill({status:200,json:currentClaim});
  }
  if(u.pathname.startsWith('/v1/supplements')){
   requests.push([req.method(),u.pathname]);
   if(req.method()==='GET'&&u.pathname.endsWith('/versions'))return route.fulfill({status:200,json:{versions:history,nextVersion:null}});
   if(req.method()==='GET'&&u.pathname==='/v1/supplements')return route.fulfill({status:200,json:{items:record?[{...record,sourceStale:currentClaim.revision!==record.source.claimRevision}]:[],nextCursor:null}});
   if(req.method()==='GET'){if(failDetail){failDetail=false;return route.fulfill({status:503,json:{message:'Synthetic supplement detail outage'}});}return route.fulfill({status:200,json:{...record,sourceStale:currentClaim.revision!==record.source.claimRevision}});}
   keys.push(req.headers()['idempotency-key']);const body=req.postDataJSON();payloads.push(body);
   if(req.method()==='POST'){
    if(conflict){conflict=false;currentClaim={...currentClaim,revision:2};return route.fulfill({status:409,json:{message:'Claim changed',error:'REVISION_CONFLICT'}});}
    if(!record){record={id:suppId,claimId,jobId,branchId:branch,source:{jobId,branchId:branch,claimRevision:2,claimSnapshot:currentClaim},revision:1,data:body.data};history=[{id:'version-1',number:1,snapshot:structuredClone(record)}];failDetail=true;}
    if(!lost){lost=true;return route.abort('failed');}return route.fulfill({status:200,json:{record,versionId:'version-1',sourceStale:false}});
   }
   assert.equal(req.headers()['if-match'],String(record.revision));record={...record,revision:record.revision+1,data:body.data};history.push({id:'version-2',number:2,snapshot:structuredClone(record)});currentClaim={...currentClaim,revision:3};return route.fulfill({status:200,json:{record,versionId:'version-2',sourceStale:true}});
  }
  if(u.pathname.startsWith('/v1/'))return route.fulfill({status:200,json:{records:[],nextCursor:null}});
  return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();return {context,page,keys,requests,payloads};
}
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const full=await open(['scope:read','jobs:read','claims:read','supplements:read','supplements:write']),p=full.page;
 await p.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Insurance claims',exact:true}).click();await p.getByText('CLAIM-ALPHA',{exact:false}).first().waitFor();
 await p.getByLabel('Claim job').selectOption(jobB);await p.getByText('Synthetic job B outage',{exact:true}).waitFor();assert.equal(await p.getByText('CLAIM-ALPHA',{exact:false}).count(),0);console.log('PASS failing a job switch clears prior job claims');
 await p.getByLabel('Claim job').selectOption(jobId);await p.getByRole('button',{name:'Open claim',exact:true}).click();await p.getByRole('button',{name:'Open supplements in Contracts',exact:true}).click();await p.getByRole('button',{name:'New supplement',exact:true}).click();
 await p.getByLabel('Supplement title').fill('Synthetic roof scope');await p.getByLabel('Requested amount observed').fill('123.45');await p.getByRole('button',{name:'Save supplement',exact:true}).click();await p.getByRole('button',{name:'Reload current details',exact:true}).click();await p.getByText(/Current claim:.*revision 2/).waitFor();assert.equal(await p.getByLabel('Supplement title').inputValue(),'Synthetic roof scope');assert.equal(await p.getByLabel('Requested amount observed').inputValue(),'123.45');
 await p.getByRole('button',{name:'Save supplement',exact:true}).click();await p.getByRole('button',{name:'Retry same supplement save',exact:true}).click();await p.getByRole('heading',{name:'Supplement saved',exact:true}).waitFor();await p.getByText('Synthetic supplement detail outage',{exact:true}).waitFor();await p.getByRole('button',{name:'Reload saved supplement',exact:true}).click();await p.getByText('Requested: $123.45 · Response: Not recorded',{exact:true}).waitFor();assert.equal(full.payloads[0].claimRevision,1);assert.equal(full.payloads[1].claimRevision,2);assert.equal(full.payloads[1].data.requestedCents,'12345');assert.equal(full.keys[1],full.keys[2]);console.log('PASS conflict preserves draft and uncertain save retries its original idempotency key');
 await p.getByRole('button',{name:'Edit supplement',exact:true}).click();await p.getByLabel('Response amount observed').fill('105.25');await p.getByLabel('Observed supplement status').selectOption('response_received');await p.getByRole('button',{name:'Save supplement',exact:true}).click();await p.getByText(/linked claim has changed since this supplement was created/i).waitFor();await p.getByText('Revision 2',{exact:true}).waitFor();assert.equal(full.payloads[3].data.responseCents,'10525');console.log('PASS manually observed response, retained history and stale source shown');
 await p.setViewportSize({width:390,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);console.log('PASS supplement details fit mobile viewport');await full.context.close();
 const restricted=await open(['scope:read','jobs:read','claims:read']),q=restricted.page;await q.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Insurance claims',exact:true}).click();await q.getByRole('button',{name:'Open claim',exact:true}).click();assert.equal(await q.getByRole('heading',{name:'Claim supplements'}).count(),0);assert.equal(restricted.requests.length,0);console.log('PASS restricted session does not fetch supplements');await restricted.context.close();
 assert.deepEqual(errors,[]);
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
