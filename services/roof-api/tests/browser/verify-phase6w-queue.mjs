import assert from 'node:assert/strict';
import {mockCatalogPage,mockCatalogCheck} from './catalog-fixture.mjs';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
const origin='http://127.0.0.1:8798',root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('No database allowed');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8798});
const branch='aaaaaaaa-0000-4000-8000-000000000003',jobA='40000000-0000-4000-8000-000000000001',jobB='40000000-0000-4000-8000-000000000002',claimId='40000000-0000-4000-8000-000000000003',s1='50000000-0000-4000-8000-000000000001',s2='50000000-0000-4000-8000-000000000002';
const job={id:jobB,branchId:branch,customerId:'40000000-0000-4000-8000-000000000005',propertyId:'40000000-0000-4000-8000-000000000006',name:'Queue Roof',number:'Q-1',revision:1,state:'draft'};
const claim={id:claimId,jobId:jobB,branchId:branch,revision:1,data:{carrier:'Synthetic carrier',claimReference:'QUEUE-CLAIM',lossDate:'2026-01-01',adjusterName:'',adjusterContact:'',status:'reported',notes:''}};
const base={claimId,jobId:jobB,branchId:branch,revision:1,data:{title:'Synthetic supplement A',status:'submitted',observedDate:'2026-01-02',requestedCents:'999999999999999',responseCents:null,reference:'',description:'',notes:''},source:{jobId:jobB,branchId:branch,claimRevision:1,claimSnapshot:claim},sourceStale:true,job:{id:jobB,number:job.number,name:job.name,state:job.state},claim:{id:claimId,carrier:claim.data.carrier,claimReference:claim.data.claimReference}};
const identity={subject:'20000000-0000-4000-8000-000000000001',tenantId:'10000000-0000-4000-8000-000000000001',entityId:'10000000-0000-4000-8000-000000000002',branchIds:[branch.toUpperCase()]};
let browser,errors=[];
async function open(grants,jobsEmpty=false){
 const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));let fail=false,queueRequests=[];
 await page.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session')return route.fulfill({status:200,json:{context:{...identity,grants},csrfToken:'synthetic-csrf'}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic company'}],branches:[{id:branch,name:'Main'}]}});
  if(u.pathname==='/health')return route.fulfill({status:200,json:{status:'ok',service:'roof-operational-api',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/workspace-catalog/check')return route.fulfill({status:200,json:mockCatalogCheck(route.request().postDataJSON().kinds,{...identity,grants})});
  if(u.pathname.startsWith('/v1/workspace-catalog/')){const type=u.pathname.split('/').at(-1),rows=({jobs:jobsEmpty?[]:[{...job,id:jobA,number:'A',name:'First job'},job]})[type]??[];return route.fulfill({status:200,json:mockCatalogPage(u,rows,{...identity,grants})});}
  if(u.pathname==='/v1/operating-records/jobs/'+jobB)return route.fulfill({status:200,json:job});
  if(u.pathname.startsWith('/v1/operating-records/'))return route.fulfill({status:200,json:{records:u.pathname.endsWith('/jobs')&&!jobsEmpty?[{...job,id:jobA,number:'A',name:'First job'},job]:[],nextCursor:null}});
  if(u.pathname==='/v1/supplements/queue'){queueRequests.push(u.search);if(fail)return route.fulfill({status:403,json:{message:'Access revoked'}});return route.fulfill({status:200,json:u.searchParams.has('cursor')?{items:[{...base,id:s2,data:{...base.data,title:'Synthetic supplement B',responseCents:'0'}}],nextCursor:null}:{items:[{...base,id:s1}],nextCursor:s1}});}
  if(u.pathname==='/v1/claims')return route.fulfill({status:200,json:{records:u.searchParams.get('jobId')===jobB?[claim]:[],nextCursor:null}});
  if(u.pathname==='/v1/claims/'+claimId+'/versions')return route.fulfill({status:200,json:{records:[],nextVersion:null}});
  if(u.pathname==='/v1/claims/'+claimId)return route.fulfill({status:200,json:claim});
  if(u.pathname==='/v1/supplements')return route.fulfill({status:200,json:{items:[{...base,id:s1}],nextCursor:null}});
  if(u.pathname==='/v1/supplements/'+s1+'/versions')return route.fulfill({status:200,json:{versions:[],nextVersion:null}});
  if(u.pathname==='/v1/supplements/'+s1)return route.fulfill({status:200,json:{...base,id:s1}});
  if(u.pathname.startsWith('/v1/'))return route.fulfill({status:200,json:{records:[],nextCursor:null}});
  return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Insurance claims',exact:true}).click();
 return {page,context,queueRequests,revoke(){fail=true;}};
}
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const full=await open(['scope:read','jobs:read','claims:read','supplements:read']),p=full.page;assert.equal(full.queueRequests.length,0);
 await p.getByRole('button',{name:'Supplement follow-up',exact:true}).click();await p.getByText('Synthetic supplement A',{exact:true}).waitFor();assert.equal(full.queueRequests.length,1);assert.match(full.queueRequests[0],/limit=25/);await p.getByText('Requested: $9999999999999.99 · Response: Not recorded',{exact:true}).waitFor();await p.getByText('Linked claim changed — review the original source.',{exact:true}).waitFor();assert.equal(await p.getByText('Synthetic supplement B',{exact:true}).count(),0);
 await p.getByRole('button',{name:'Load more supplements',exact:true}).click();await p.getByText('Synthetic supplement B',{exact:true}).waitFor();assert.match(full.queueRequests[1],new RegExp(s1));await p.getByText('Requested: $9999999999999.99 · Response: $0.00',{exact:true}).waitFor();console.log('PASS bounded pagination, exact cents, source status and null-versus-zero');
 await p.getByRole('button',{name:'Open supplement',exact:true}).first().click();await p.getByRole('heading',{name:'Synthetic supplement A',exact:true}).waitFor();assert.equal(await p.getByLabel('Contract job').inputValue(),jobB);console.log('PASS queue opens the scoped job, claim and supplement');
 await p.getByRole('button',{name:'Open insurance claim',exact:true}).click();await p.getByRole('button',{name:'Supplement follow-up',exact:true}).click();await p.getByText('Synthetic supplement A',{exact:true}).waitFor();await p.setViewportSize({width:390,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 full.revoke();await p.getByRole('button',{name:'Refresh supplement follow-up',exact:true}).click();await p.getByText('Synthetic supplement A',{exact:true}).waitFor({state:'hidden'});assert.equal(await p.getByText('Synthetic supplement A',{exact:true}).count(),0);console.log('PASS mobile and access failure clear prior queue');
 await full.context.close();const restricted=await open(['scope:read','jobs:read','claims:read']);assert.equal(await restricted.page.getByRole('button',{name:'Supplement follow-up',exact:true}).count(),0);assert.equal(restricted.queueRequests.length,0);await restricted.context.close();console.log('PASS restricted sessions cannot access the queue');
 const empty=await open(['scope:read','jobs:read','claims:read','supplements:read'],true);await empty.page.getByRole('button',{name:'Supplement follow-up',exact:true}).click();await empty.page.getByText('Synthetic supplement A',{exact:true}).waitFor();await empty.page.getByRole('button',{name:'Open supplement',exact:true}).first().click();await empty.page.getByRole('heading',{name:'Synthetic supplement A',exact:true}).waitFor();await empty.context.close();console.log('PASS queue remains reachable when no jobs have been loaded');
 assert.deepEqual(errors,[]);
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
