import assert from 'node:assert/strict';
import {mockCatalogPage,mockCatalogCheck} from './catalog-fixture.mjs';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
const origin='http://127.0.0.1:8798',root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('No database allowed');}},authenticate:async()=>{throw Error('Unexpected backend request');}});await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8798});
const branch='aaaaaaaa-0000-4000-8000-000000000003',jobA='40000000-0000-4000-8000-000000000001',jobB='40000000-0000-4000-8000-000000000002',claimId='40000000-0000-4000-8000-000000000003',suppId='50000000-0000-4000-8000-000000000001',e1='60000000-0000-4000-8000-000000000001',e2='60000000-0000-4000-8000-000000000002';
const job={id:jobB,branchId:branch,customerId:'40000000-0000-4000-8000-000000000005',propertyId:'40000000-0000-4000-8000-000000000006',name:'Evidence queue roof',number:'EQ-1',revision:1,state:'draft'};
const claim={id:claimId,jobId:jobB,branchId:branch,revision:1,data:{carrier:'Synthetic evidence carrier',claimReference:'EVIDENCE-QUEUE',lossDate:'2026-01-01',adjusterName:'',adjusterContact:'',status:'reported',notes:''}};
const supplement={id:suppId,claimId,jobId:jobB,branchId:branch,revision:1,data:{title:'Queue supplement',status:'draft',observedDate:'',requestedCents:'100',responseCents:null,reference:'',description:'',notes:''},source:{jobId:jobB,branchId:branch,claimRevision:1,claimSnapshot:claim},sourceStale:true};
const item={id:e1,supplementId:suppId,claimId,jobId:jobB,branchId:branch,revision:1,data:{title:'Evidence request A',category:'Photo',status:'needed',dueDate:'2027-03-15',notes:''},source:{claimId,jobId:jobB,branchId:branch,supplementRevision:1,supplementSnapshot:supplement},sourceStale:true};
const row={...item,job:{id:jobB,number:job.number,name:job.name,state:job.state},claim:{id:claimId,carrier:claim.data.carrier,claimReference:claim.data.claimReference},supplement:{id:suppId,title:supplement.data.title,revision:1,sourceStale:true}};
const identity={subject:'20000000-0000-4000-8000-000000000001',tenantId:'10000000-0000-4000-8000-000000000001',entityId:'10000000-0000-4000-8000-000000000002',branchIds:[branch.toUpperCase()]};let browser,errors=[];
async function open(grants,jobsEmpty=false){
 const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));let mode='',requests=[];
 await page.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session')return route.fulfill({status:200,json:{context:{...identity,grants},csrfToken:'synthetic-csrf'}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic company'}],branches:[{id:branch,name:'Main'}]}});
  if(u.pathname==='/health')return route.fulfill({status:200,json:{status:'ok',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/workspace-catalog/check')return route.fulfill({status:200,json:mockCatalogCheck(route.request().postDataJSON().kinds,{...identity,grants})});
  if(u.pathname.startsWith('/v1/workspace-catalog/')){const type=u.pathname.split('/').at(-1),rows=({jobs:jobsEmpty?[]:[{...job,id:jobA,number:'A',name:'First job'},job]})[type]??[];return route.fulfill({status:200,json:mockCatalogPage(u,rows,{...identity,grants})});}
  if(u.pathname==='/v1/operating-records/jobs/'+jobB)return route.fulfill({status:200,json:job});
  if(u.pathname.startsWith('/v1/operating-records/'))return route.fulfill({status:200,json:{records:u.pathname.endsWith('/jobs')&&!jobsEmpty?[{...job,id:jobA,number:'A',name:'First job'},job]:[],nextCursor:null}});
  if(u.pathname==='/v1/supplement-evidence/queue'){requests.push(u.search);if(mode==='conflict')return route.fulfill({status:409,json:{message:'List changed',code:'QUEUE_CHANGED'}});if(mode==='revoked')return route.fulfill({status:403,json:{message:'Access revoked'}});if(u.searchParams.get('status')==='gathering')return route.fulfill({status:200,json:{items:[],nextCursor:null}});return route.fulfill({status:200,json:u.searchParams.has('cursor')?{items:[{...row,id:e2,data:{...item.data,title:'Evidence request B',dueDate:''}}],nextCursor:null}:{items:[row],nextCursor:u.searchParams.has('through')?null:e1}});}
  if(u.pathname==='/v1/claims')return route.fulfill({status:200,json:{records:u.searchParams.get('jobId')===jobB?[claim]:[],nextCursor:null}});
  if(u.pathname==='/v1/claims/'+claimId+'/versions')return route.fulfill({status:200,json:{records:[],nextVersion:null}});
  if(u.pathname==='/v1/claims/'+claimId)return route.fulfill({status:200,json:claim});
  if(u.pathname==='/v1/supplements')return route.fulfill({status:200,json:{items:[supplement],nextCursor:null}});
  if(u.pathname==='/v1/supplements/'+suppId+'/versions')return route.fulfill({status:200,json:{versions:[],nextVersion:null}});
  if(u.pathname==='/v1/supplements/'+suppId)return route.fulfill({status:200,json:supplement});
  if(u.pathname==='/v1/supplement-evidence')return route.fulfill({status:200,json:{items:[item],nextCursor:null}});
  if(u.pathname==='/v1/supplement-evidence/'+e1+'/versions')return route.fulfill({status:200,json:{versions:[],nextVersion:null}});
  if(u.pathname==='/v1/supplement-evidence/'+e1)return route.fulfill({status:200,json:item});
  if(u.pathname.startsWith('/v1/'))return route.fulfill({status:200,json:{records:[],nextCursor:null}});return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Insurance claims',exact:true}).click();return {page,context,requests,setMode(x){mode=x;}};
}
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const f=await open(['scope:read','jobs:read','claims:read','supplements:read']),p=f.page;await p.getByRole('button',{name:'Evidence follow-up',exact:true}).click();await p.getByText('Evidence request A',{exact:true}).waitFor();assert.match(f.requests[0],/limit=25/);await p.getByText('Linked supplement changed — review the original source.',{exact:true}).waitFor();await p.getByText("Linked claim changed — review the supplement's original source.",{exact:true}).waitFor();
 await p.getByRole('button',{name:'Load more evidence items'}).click();await p.getByText('Evidence request B',{exact:true}).waitFor();assert.match(f.requests[1],new RegExp(e1));
 await p.getByLabel('Filter evidence status').selectOption('gathering');await p.getByText('No evidence items found for these filters and accessible jobs.').waitFor();assert.match(f.requests.at(-1),/status=gathering/);
 await p.getByLabel('Filter evidence status').selectOption('needed');await p.getByText('Evidence request A',{exact:true}).waitFor();await p.getByLabel('Follow-up through').fill('2027-03-16');await p.getByText('Items without a follow-up date are excluded by this date filter.').waitFor();await p.waitForTimeout(100);assert.match(f.requests.at(-1),/through=2027-03-16/);console.log('PASS bounded pages, source warnings and server filters');
 await p.getByRole('button',{name:'Open evidence item',exact:true}).click();await p.getByRole('heading',{name:'Evidence request A',exact:true}).waitFor();assert.equal(await p.getByLabel('Contract job').inputValue(),jobB);console.log('PASS cross-job deep link opens the claim, supplement and evidence');
 await p.getByRole('button',{name:'Open insurance claim',exact:true}).click();await p.getByRole('button',{name:'Evidence follow-up',exact:true}).click();await p.getByText('Evidence request A',{exact:true}).waitFor();await p.setViewportSize({width:390,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);f.setMode('conflict');await p.getByRole('button',{name:'Refresh evidence follow-up'}).click();await p.getByText('An item changed while loading. Refresh the list to see the current results.').waitFor();assert.equal(await p.getByText('Evidence request A',{exact:true}).count(),0);console.log('PASS conflict clears private rows and mobile has no overflow');
 f.setMode('revoked');await p.getByRole('button',{name:'Refresh evidence follow-up'}).click();await p.getByText('Evidence request A',{exact:true}).waitFor({state:'hidden'});await f.context.close();
 const restricted=await open(['scope:read','jobs:read','claims:read']);assert.equal(await restricted.page.getByRole('button',{name:'Evidence follow-up',exact:true}).count(),0);assert.equal(restricted.requests.length,0);await restricted.context.close();
 const empty=await open(['scope:read','jobs:read','claims:read','supplements:read'],true);await empty.page.getByRole('button',{name:'Evidence follow-up'}).click();await empty.page.getByText('Evidence request A',{exact:true}).waitFor();await empty.page.getByRole('button',{name:'Open evidence item',exact:true}).click();await empty.page.getByRole('heading',{name:'Evidence request A',exact:true}).waitFor();await empty.context.close();console.log('PASS restricted sessions cannot open the queue, and a scoped unloaded job can be opened');assert.deepEqual(errors,[]);
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
