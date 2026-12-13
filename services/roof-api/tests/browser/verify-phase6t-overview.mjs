import assert from 'node:assert/strict';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import {handleCurrentOverviewRead} from './group-reporting-overview-mocks.mjs';

// Isolated browser QA: no live server or database is contacted. The local
// Vite server serves source; Playwright supplies only synthetic API responses.
const root=path.resolve('../..'),origin='http://127.0.0.1:5186';
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('Database access is not allowed in synthetic overview browser QA');}},authenticate:async()=>{throw Error('Unexpected backend authentication');}});await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:5186});
let browser;const checks=[],errors=[];
const check=x=>{checks.push(x);console.log('PASS '+x);};
const ident={subject:'20000000-0000-4000-8000-000000000001',tenantId:'10000000-0000-4000-8000-000000000001',entityId:'10000000-0000-4000-8000-000000000002',branchIds:['10000000-0000-4000-8000-000000000003'],requestId:'synthetic-browser'};
const organization={entities:[{id:ident.entityId,name:'Synthetic company'}],branches:[{id:ident.branchIds[0],name:'Synthetic branch'}],tenants:[]};
const uid=n=>`40000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const customers=Array.from({length:105},(_,i)=>({id:uid(i+1),displayName:`Synthetic overview customer ${i+1}`,revision:1}));
const properties=[{id:uid(201),customerId:customers[0].id,addressLine1:'1 Example St',city:'Austin',revision:1},{id:uid(202),customerId:customers[0].id,addressLine1:'2 Example St',city:'Austin',revision:1}];
const jobs=[{id:uid(301),branchId:ident.branchIds[0],customerId:customers[0].id,propertyId:properties[0].id,number:'OVERVIEW-1',name:'Synthetic overview job',state:'draft',revision:1}];
const fullGrants=['scope:read','customers:read','properties:read','jobs:read','leads:read','inspections:read','estimates:read','purchasing:read','production:read','finance:read','payables:read','contracts:read','proposals:read','takeoffs:read','documents:read','material-receipts:read','delivery-resolution:read','field:read','completion:read','cost:read','handoff:read','finance:entity','billing:read'];
async function openPage(grants=fullGrants,{health=true,financeDenied=false,scannerConfigured=false}={}){
 const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage();let expired=false,hold=false,releaseHold,requested=[],financeRequests=0;
 page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session'){
   if(hold)await new Promise(resolve=>releaseHold=resolve);
   return route.fulfill(expired?{status:401,json:{message:'Session expired'}}:{status:200,json:{context:{...ident,grants},csrfToken:'synthetic-csrf'}});
  }
  if(u.pathname==='/auth/logout')return route.fulfill({status:204});
  if(u.pathname==='/health')return route.fulfill(health?{status:200,json:{status:'ok',service:'roof-operational-api',scannerConfigured,realDataReady:false}}:{status:503,json:{status:'unavailable'}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:organization});
  if(await handleCurrentOverviewRead(route,u,{...ident,grants},{customers,properties,jobs},requested))return;
  const m=/^\/v1\/operating-records\/(customers|properties|jobs)$/.exec(u.pathname);
  if(m){requested.push(m[1]);const list={customers,properties,jobs}[m[1]],start=u.searchParams.has('afterId')?100:0;return route.fulfill({status:200,json:{records:list.slice(start,start+100),nextCursor:start===0&&list.length>100?list[99].id:null}});}
  if(u.pathname==='/v1/finance-foundation'){financeRequests++;if(financeDenied)return route.fulfill({status:403,json:{message:'Entity-wide branch scope required'}});}
  if(u.pathname.startsWith('/v1/'))return route.fulfill({status:200,json:{records:[],nextCursor:null}});
  return route.continue();
 });
 await page.goto(origin+'/workspace',{waitUntil:'domcontentloaded',timeout:30000});
 return {context,page,requested,getFinanceRequests:()=>financeRequests,setExpired:()=>expired=true,holdSession:()=>hold=true,releaseSession:()=>{hold=false;releaseHold?.();}};
}
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 // Assertions are below, based on the implemented Phase 6Q overview contract.
 const full=await openPage(),p=full.page;
 await p.getByRole('heading',{name:'Your records',exact:true}).waitFor();
 const records=p.getByRole('region',{name:'Your records'}),workspaces=p.getByRole('region',{name:'Open a workspace'});
 assert.match(await records.getByRole('button',{name:'View customers records',exact:true}).innerText(),/105/);
 assert.match(await records.getByRole('button',{name:'View properties records',exact:true}).innerText(),/2/);
 assert.match(await records.getByRole('button',{name:'View jobs records',exact:true}).innerText(),/1/);
 assert.equal(full.requested.filter(x=>x==='customers').length,2,'all paginated customers should be loaded before count');
 assert.match(await records.innerText(),/Loaded records available to your current access/i);
 await p.getByText('Pilot setup in progress',{exact:true}).waitFor();await p.getByText('Scanner not configured',{exact:true}).waitFor();await p.getByRole('region',{name:'Readiness',exact:true}).getByText(/^(QuickBooks remains authoritative|Production ledger approval)$/).waitFor();
 check('complete paginated accessible record counts and accurate readiness are displayed');
 for(const name of ['Open leads','Open inspections','Open estimates','Open jobs','Open purchasing','Open production','Open financial foundation','Open bills & credits'])assert.equal(await workspaces.getByRole('button',{name,exact:true}).count(),1,`${name} missing`);
 await workspaces.getByRole('button',{name:'Open jobs',exact:true}).click();await p.getByRole('heading',{name:'Jobs',exact:true,level:1}).waitFor();await p.getByText('Synthetic overview job',{exact:true}).waitFor();
 await p.getByRole('button',{name:'RoofUs dashboard',exact:true}).click();await p.getByRole('heading',{name:'Your records',exact:true}).waitFor();check('permitted workspace cards navigate to real protected sections');
 await p.setViewportSize({width:390,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await fs.mkdir(path.join(root,'artifacts/browser/phase6t'),{recursive:true});await p.screenshot({path:path.join(root,'artifacts/browser/phase6t/overview-mobile.png'),animations:'disabled'});check('overview fits a mobile viewport');
 full.holdSession();await p.getByRole('button',{name:'Refresh workspace',exact:true}).click();await p.getByRole('heading',{name:'Opening your workspace…',exact:true}).waitFor();assert.equal(await p.getByText('Synthetic overview job',{exact:true}).count(),0);assert.equal(await p.getByRole('heading',{name:'Your records',exact:true}).count(),0);
 full.setExpired();full.releaseSession();await p.getByRole('heading',{name:'Your session has ended',exact:true}).waitFor();assert.equal(await p.getByRole('heading',{name:'Your records',exact:true}).count(),0);assert.equal(await p.getByText('105',{exact:true}).count(),0);check('refresh loading and expired session clear private overview content');await full.context.close();
 const restricted=await openPage(['scope:read','leads:read']);const q=restricted.page;await q.getByRole('heading',{name:'Open a workspace',exact:true}).waitFor();const region=q.getByRole('region',{name:'Open a workspace'});
 assert.equal(await region.getByRole('button',{name:'Open leads',exact:true}).count(),1);for(const name of ['Open jobs','Open estimates','Open purchasing','Open production','Open financial foundation','Open bills & credits'])assert.equal(await region.getByRole('button',{name,exact:true}).count(),0);
 assert.equal(restricted.requested.length,0,'restricted session must not request inaccessible record lists');assert.equal(await q.getByText('No customer, property or job records are available with this session’s permissions.',{exact:true}).count(),1);check('workspace shortcuts and record loading respect restricted grants');await restricted.context.close();
 const finance=await openPage(fullGrants,{financeDenied:true});await finance.page.getByRole('region',{name:'Open a workspace'}).getByRole('button',{name:'Open financial foundation',exact:true}).click();await finance.page.getByRole('heading',{name:'Financial foundation',exact:true,level:1}).waitFor();await finance.page.getByRole('button',{name:'Retry finance workspace',exact:true}).waitFor();await finance.page.getByText('Entity-wide branch scope required',{exact:true}).waitFor();await new Promise(resolve=>setTimeout(resolve,600));assert.equal(finance.getFinanceRequests(),1,'403 must not cause a reload loop');check('entity-scope denial is visible without a reload loop');await finance.context.close();
 const signed=await openPage();await signed.page.getByRole('heading',{name:'Your records',exact:true}).waitFor();await signed.page.getByRole('button',{name:'Sign out',exact:true}).click();await signed.page.getByRole('heading',{name:'One workspace. Every roof.',exact:true}).waitFor();assert.equal(await signed.page.getByRole('heading',{name:'Your records',exact:true}).count(),0);check('sign-out removes private overview content');await signed.context.close();
 const unavailable=await openPage(fullGrants,{health:false});await unavailable.page.getByText('Pilot readiness unavailable',{exact:true}).waitFor();await unavailable.page.getByText('Scanner status unavailable',{exact:true}).waitFor();assert.equal(await unavailable.page.getByText('Scanner not configured',{exact:true}).count(),0);check('failed readiness request is reported as unavailable');await unavailable.context.close();
 const configured=await openPage(fullGrants,{scannerConfigured:true});await configured.page.getByText('Scanner configured',{exact:true}).waitFor();await configured.page.getByText('Documents require a clean scan. Configuration alone does not prove that scanner checks pass or that it is ready for company data.',{exact:true}).waitFor();assert.equal(await configured.page.getByText('Scanner checks passed',{exact:true}).count(),0);check('scanner configuration does not claim readiness or successful checks');await configured.context.close();
 assert.deepEqual(errors,[]);await fs.writeFile(path.join(root,'docs/rollout/phase6t-overview-browser.json'),JSON.stringify({verifiedAt:new Date().toISOString(),checks,errors,method:'Isolated browser with synthetic intercepted API; no live data'},null,2)+'\n');console.log(JSON.stringify({phase:'P6T',checks,errors}));
} finally {await browser?.close();app.server.closeAllConnections();await app.close();}
