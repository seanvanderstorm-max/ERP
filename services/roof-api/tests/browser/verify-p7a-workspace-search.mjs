import assert from 'node:assert/strict';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
const origin='http://127.0.0.1:8798',root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('No database allowed');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8798});
const branch='10000000-0000-4000-8000-000000000003',jobId='40000000-0000-4000-8000-000000000001',job2='40000000-0000-4000-8000-000000000002',customerId='50000000-0000-4000-8000-000000000001';
const job={id:jobId,branchId:branch,customerId,propertyId:'60000000-0000-4000-8000-000000000001',name:'Acme roof',number:'J-100',state:'draft',revision:1},customer={id:customerId,displayName:'Acme customer',revision:1};
const identity={subject:'20000000-0000-4000-8000-000000000001',tenantId:'10000000-0000-4000-8000-000000000001',entityId:'10000000-0000-4000-8000-000000000002',branchIds:[branch]};
let browser,errors=[];
async function open(initialGrants){
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));let grants=initialGrants,mode='',calls=[];
 await page.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session')return route.fulfill({status:200,json:{context:{...identity,grants},csrfToken:'synthetic-csrf'}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic company'}],branches:[{id:branch,name:'Main'}]}});
  if(u.pathname==='/health')return route.fulfill({status:200,json:{status:'ok',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/workspace-search/jobs/'+jobId){if(mode==='detail-forbidden')return route.fulfill({status:403,json:{message:'Access revoked'}});if(mode==='detail-missing')return route.fulfill({status:404,json:{message:'Job no longer available'}});if(mode==='open-slow')await new Promise(resolve=>setTimeout(resolve,900));return route.fulfill({status:200,json:job}).catch(()=>{});}
  if(u.pathname==='/v1/workspace-search/customers/'+customerId)return route.fulfill({status:200,json:customer});
  if(u.pathname==='/v1/workspace-catalog/check')return route.fulfill({status:200,json:{scope:{...identity,grants},fingerprints:Object.fromEntries(JSON.parse(route.request().postData()).kinds.map(kind=>[kind,'a'.repeat(64)]))}});
  if(u.pathname.startsWith('/v1/workspace-catalog/'))return route.fulfill({status:200,json:{records:[],nextCursor:null,scope:{...identity,grants},catalogFingerprint:'a'.repeat(64)}});
  if(u.pathname.startsWith('/v1/operating-records/'))return route.fulfill({status:200,json:{records:[],nextCursor:null}});
  if(u.pathname==='/v1/workspace-search'){
   const payload=route.request().postDataJSON();assert.equal(route.request().method(),'POST');assert.equal(u.search,'');assert.equal(route.request().headers()['x-csrf-token'],'synthetic-csrf');calls.push(payload);const q=payload.query,kind=payload.kind;
   if(mode==='forbidden')return route.fulfill({status:403,json:{message:'Access revoked'}});
   if(mode==='conflict')return route.fulfill({status:409,json:{message:'List changed'}});
   if(mode==='detail-missing'&&kind==='jobs')return route.fulfill({status:200,json:{items:[],nextCursor:null}});
   if(q==='Slow')await new Promise(resolve=>setTimeout(resolve,900));
   if(q==='Slow')return route.fulfill({status:200,json:{items:kind==='jobs'?[{...job,name:'Stale roof'}]:[],nextCursor:null}}).catch(()=>{});
   if(q!=='Acme')return route.fulfill({status:200,json:{items:[],nextCursor:null}});
   if(kind==='customers')return route.fulfill({status:200,json:{items:[customer],nextCursor:null}});
   return route.fulfill({status:200,json:payload.cursor?{items:[{...job,id:job2,name:'Acme second roof',number:'J-101'}],nextCursor:null}:{items:[job],nextCursor:jobId}});
  }
  if(u.pathname.startsWith('/v1/'))return route.fulfill({status:200,json:{records:[],nextCursor:null}});return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();return {page,context,calls,setMode:x=>mode=x,setGrants:x=>grants=x};
}
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const f=await open(['scope:read','jobs:read','customers:read']),p=f.page,input=p.getByRole('textbox',{name:'Search jobs and customers'});
 await input.fill('Acme');await p.getByText('Acme roof',{exact:true}).waitFor();await p.getByText('Acme customer',{exact:true}).waitFor();assert.equal(await input.evaluate(el=>document.activeElement===el),true);
 assert.equal(f.calls.filter(x=>x.kind==='jobs').length,1);assert.equal(f.calls.filter(x=>x.kind==='customers').length,1);
 await p.getByRole('button',{name:'Load more jobs'}).click();await p.getByText('Acme second roof',{exact:true}).waitFor();console.log('PASS search shows both permitted kinds, preserves typing focus and pages results');
 await p.getByRole('button',{name:'Open customer'}).click();await p.getByRole('heading',{name:'Acme customer',level:2,exact:true}).waitFor();await p.getByRole('button',{name:'Back to search'}).click();await p.getByText('Acme roof',{exact:true}).waitFor();
 await p.getByRole('button',{name:'Open job',exact:true}).first().click();await p.getByRole('heading',{name:'Job details',exact:true}).waitFor();await p.getByText('Number J-100 · draft').waitFor();console.log('PASS opens fresh customer and job details outside the initial lists');
 await p.getByRole('button',{name:'Back to search'}).click();await input.fill('Slow');await p.waitForTimeout(400);await input.fill('No match');await p.getByText('No matching jobs found.').waitFor();await p.waitForTimeout(1000);assert.equal(await p.getByText('Stale roof',{exact:true}).count(),0);
 await p.setViewportSize({width:390,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await p.getByRole('button',{name:'Search jobs and customers'}).click();console.log('PASS changed queries discard late results and mobile search fits');
 await input.fill('Acme');await p.getByText('Acme roof',{exact:true}).waitFor();f.setMode('open-slow');await p.getByRole('button',{name:'Open job',exact:true}).first().click();await input.fill('No match');await p.getByText('No matching jobs found.').waitFor();await p.waitForTimeout(1000);assert.equal(await p.getByRole('heading',{name:'Job details',exact:true}).count(),0);f.setMode('');
 await input.fill('Acme');await p.getByText('Acme roof',{exact:true}).waitFor();f.setMode('conflict');await p.getByRole('button',{name:'Load more jobs'}).click();await p.getByText('Records changed while searching. Retry to see the current results.').waitFor();assert.equal(await p.getByText('Acme roof',{exact:true}).count(),0);f.setMode('');await p.getByRole('button',{name:'Retry search'}).click();await p.getByText('Acme roof',{exact:true}).waitFor();console.log('PASS delayed open is discarded; conflict clears results and retries');
 f.setMode('detail-missing');await p.getByRole('button',{name:'Open job',exact:true}).first().click();await p.getByText('Job no longer available').waitFor();await p.getByText('No matching jobs found.').waitFor();assert.equal(await p.getByText('Acme roof',{exact:true}).count(),0);console.log('PASS inaccessible job clears stale search results');
 f.setMode('');await input.fill('No match');await p.getByText('No matching jobs found.').waitFor();await input.fill('Acme');await p.getByText('Acme roof',{exact:true}).waitFor();f.setMode('detail-forbidden');await p.getByRole('button',{name:'Open job',exact:true}).first().click();await p.getByText('Enter at least two characters to search jobs and customers.').waitFor();assert.equal(await p.getByRole('heading',{name:'Job details',exact:true}).count(),0);assert.equal(await p.getByText('Acme roof',{exact:true}).count(),0);await f.context.close();console.log('PASS revoked access cannot open a stale result');
 const restricted=await open(['scope:read','jobs:read']);await restricted.page.getByRole('textbox',{name:'Search jobs and customers'}).fill('Acme');await restricted.page.getByText('Acme roof',{exact:true}).waitFor();assert.equal(restricted.calls.some(x=>x.kind==='customers'),false);assert.equal(await restricted.page.getByText('Acme customer',{exact:true}).count(),0);await restricted.context.close();console.log('PASS restricted sessions do not query customers');assert.deepEqual(errors,[]);
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
