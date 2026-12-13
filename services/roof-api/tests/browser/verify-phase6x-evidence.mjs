import assert from 'node:assert/strict';
import {mockCatalogPage,mockCatalogCheck} from './catalog-fixture.mjs';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
const root=path.resolve('../..'),origin='http://127.0.0.1:8798';
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('No database allowed');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8798});
const branch='10000000-0000-4000-8000-000000000003',jobId='40000000-0000-4000-8000-000000000001',claimId='40000000-0000-4000-8000-000000000003',suppId='40000000-0000-4000-8000-000000000004',itemId='40000000-0000-4000-8000-000000000005';
const job={id:jobId,branchId:branch,customerId:'40000000-0000-4000-8000-000000000006',propertyId:'40000000-0000-4000-8000-000000000007',name:'Evidence test job',number:'EVIDENCE-JOB',revision:1,state:'draft'};
const claim={id:claimId,jobId,branchId:branch,revision:1,data:{carrier:'Evidence carrier',claimReference:'EVIDENCE-CLAIM',lossDate:'2026-01-01',adjusterName:'',adjusterContact:'',status:'reported',notes:''}};
const identity={subject:'20000000-0000-4000-8000-000000000001',tenantId:'10000000-0000-4000-8000-000000000001',entityId:'10000000-0000-4000-8000-000000000002',branchIds:[branch]};
let browser;const errors=[];
async function open(grants){
 const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 let supplement={id:suppId,claimId,jobId,branchId:branch,source:{jobId,branchId:branch,claimRevision:1,claimSnapshot:claim},revision:1,data:{title:'Synthetic supplement',reference:'',description:'',requestedCents:'12345',responseCents:null,status:'draft',observedDate:'',notes:''}},record=null,history=[],conflict=true,lost=false;const keys=[],requests=[],payloads=[];
 const extra=()=>record?{...record,sourceStale:supplement.revision!==record.source.supplementRevision}:null;
 await page.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session')return route.fulfill({status:200,json:{context:{...identity,grants},csrfToken:'synthetic-csrf'}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic company'}],branches:[{id:branch,name:'Main'}]}});
  if(u.pathname==='/health')return route.fulfill({status:200,json:{status:'ok',service:'roof-operational-api',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/workspace-catalog/check')return route.fulfill({status:200,json:mockCatalogCheck(route.request().postDataJSON().kinds,{...identity,grants})});
  if(u.pathname.startsWith('/v1/workspace-catalog/')){const type=u.pathname.split('/').at(-1),rows=({jobs:[job]})[type]??[];return route.fulfill({status:200,json:mockCatalogPage(u,rows,{...identity,grants})});}
  if(u.pathname.startsWith('/v1/operating-records/'))return route.fulfill({status:200,json:{records:u.pathname.endsWith('/jobs')?[job]:[],nextCursor:null}});
  if(u.pathname.startsWith('/v1/claims')){
   if(u.pathname.endsWith('/versions'))return route.fulfill({status:200,json:{records:[],nextVersion:null}});
   if(u.pathname==='/v1/claims')return route.fulfill({status:200,json:{records:[claim],nextCursor:null}});
   return route.fulfill({status:200,json:claim});
  }
  if(u.pathname.startsWith('/v1/supplement-evidence')){
   requests.push([req.method(),u.pathname]);
   if(req.method()==='GET'&&u.pathname.endsWith('/versions'))return route.fulfill({status:200,json:{versions:history,nextVersion:null}});
   if(req.method()==='GET'&&u.pathname==='/v1/supplement-evidence')return route.fulfill({status:200,json:{items:record?[extra()]:[],nextCursor:null}});
   if(req.method()==='GET')return route.fulfill({status:200,json:extra()});
   keys.push(req.headers()['idempotency-key']);const body=req.postDataJSON();payloads.push(body);
   if(req.method()==='POST'){
    if(conflict){conflict=false;supplement={...supplement,revision:2};return route.fulfill({status:409,json:{message:'Supplement changed',error:'REVISION_CONFLICT'}});}
    if(!record){record={id:itemId,supplementId:suppId,claimId,jobId,branchId:branch,source:{supplementVersionId:'40000000-0000-4000-8000-000000000008',supplementRevision:2,supplementSnapshot:structuredClone(supplement),claimId,jobId,branchId:branch},revision:1,data:body.data};history=[{id:'version-1',number:1,snapshot:structuredClone(record)}];}
    if(!lost){lost=true;return route.abort('failed');}return route.fulfill({status:200,json:{record,versionId:'version-1',sourceStale:false}});
   }
   assert.equal(req.headers()['if-match'],String(record.revision));record={...record,revision:record.revision+1,data:body.data};history.push({id:'version-2',number:2,snapshot:structuredClone(record)});supplement={...supplement,revision:3};return route.fulfill({status:200,json:{record,versionId:'version-2',sourceStale:true}});
  }
  if(u.pathname.startsWith('/v1/supplements')){
   if(u.pathname.endsWith('/versions'))return route.fulfill({status:200,json:{versions:[],nextVersion:null}});
   if(u.pathname==='/v1/supplements')return route.fulfill({status:200,json:{items:[{...supplement,sourceStale:false}],nextCursor:null}});
   return route.fulfill({status:200,json:{...supplement,sourceStale:false}});
  }
  if(u.pathname.startsWith('/v1/'))return route.fulfill({status:200,json:{records:[],nextCursor:null}});
  return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();return {context,page,keys,requests,payloads};
}
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const full=await open(['scope:read','jobs:read','claims:read','supplements:read','supplements:write']),p=full.page;
 await p.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Insurance claims',exact:true}).click();await p.getByRole('button',{name:'Open claim',exact:true}).click();await p.getByRole('button',{name:'Open supplements in Contracts',exact:true}).click();await p.getByRole('button',{name:'Open supplement',exact:true}).click();await p.getByRole('button',{name:'New evidence item',exact:true}).click();
 await p.getByLabel('Evidence item title').fill('Synthetic measurements');await p.getByLabel('Evidence category').fill('Roof measurements');await p.getByLabel('Evidence follow-up date').fill('2027-05-20');await p.getByRole('button',{name:'Save evidence item',exact:true}).click();await p.getByRole('button',{name:'Reload evidence details',exact:true}).click();await p.getByText(/Current supplement:.*revision 2/).waitFor();assert.equal(await p.getByLabel('Evidence item title').inputValue(),'Synthetic measurements');assert.equal(await p.getByLabel('Evidence follow-up date').inputValue(),'2027-05-20');
 await p.getByRole('button',{name:'Save evidence item',exact:true}).click();await p.getByRole('button',{name:'Retry same evidence save',exact:true}).click();await p.getByText('Linked supplement revision 2 · Synthetic supplement',{exact:true}).waitFor();assert.equal(full.payloads[0].supplementRevision,1);assert.equal(full.payloads[1].supplementRevision,2);assert.equal(full.keys[1],full.keys[2]);console.log('PASS conflict preserves draft and uncertain save retries original key');
 await p.getByRole('button',{name:'Edit evidence item',exact:true}).click();await p.getByLabel('Observed evidence status').selectOption('obtained');await p.getByLabel('Evidence notes').fill('Reported measurements received');await p.getByRole('button',{name:'Save evidence item',exact:true}).click();await p.getByText(/linked supplement has changed since this item was created/i).waitFor();await p.getByText('Evidence revision 2',{exact:true}).waitFor();console.log('PASS observed status, retained history and stale source');
 await p.setViewportSize({width:390,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);console.log('PASS evidence details fit mobile');await full.context.close();
 const restricted=await open(['scope:read','jobs:read','claims:read']),q=restricted.page;await q.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Insurance claims',exact:true}).click();await q.getByRole('button',{name:'Open claim',exact:true}).click();assert.equal(await q.getByText('Evidence checklist',{exact:true}).count(),0);assert.equal(restricted.requests.length,0);console.log('PASS restricted session cannot fetch evidence');await restricted.context.close();
 assert.deepEqual(errors,[]);
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
