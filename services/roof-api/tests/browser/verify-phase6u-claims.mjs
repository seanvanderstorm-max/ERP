import assert from 'node:assert/strict';
import {mockCatalogPage,mockCatalogCheck} from './catalog-fixture.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';

// Browser-only workflow test: all business responses are synthetic.
const root=path.resolve('../..'),origin='http://127.0.0.1:8796';
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('No database allowed in claims browser test');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8796});
const jobId='40000000-0000-4000-8000-000000000001',claimId='40000000-0000-4000-8000-000000000002',branch='10000000-0000-4000-8000-000000000003',job={id:jobId,branchId:branch,customerId:'40000000-0000-4000-8000-000000000003',propertyId:'40000000-0000-4000-8000-000000000004',name:'Synthetic claims job',number:'CLAIM-JOB',revision:1,state:'draft'};
const identity={subject:'20000000-0000-4000-8000-000000000001',tenantId:'10000000-0000-4000-8000-000000000001',entityId:'10000000-0000-4000-8000-000000000002',branchIds:[branch]};
let browser;const checks=[],errors=[];const check=value=>{checks.push(value);console.log('PASS '+value);};
async function open(grants,{conflictFirst=false,identityConflict=false}={}){
 const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 let record=null,versions=[],lost=false,failDetail=false,currentJob=job,conflict=conflictFirst;const keys=[],requests=[],payloads=[];
 await page.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session')return route.fulfill({status:200,json:{context:{...identity,grants},csrfToken:'synthetic-csrf'}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic company'}],branches:[{id:branch,name:'Main'}]}});
  if(u.pathname==='/health')return route.fulfill({status:200,json:{status:'ok',service:'roof-operational-api',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/operating-records/jobs/'+jobId)return route.fulfill({status:200,json:currentJob});
  if(u.pathname==='/v1/workspace-catalog/check')return route.fulfill({status:200,json:mockCatalogCheck(route.request().postDataJSON().kinds,{...identity,grants})});
  if(u.pathname.startsWith('/v1/workspace-catalog/')){const type=u.pathname.split('/').at(-1),rows=({jobs:[currentJob]})[type]??[];return route.fulfill({status:200,json:mockCatalogPage(u,rows,{...identity,grants})});}
  if(u.pathname.startsWith('/v1/operating-records/'))return route.fulfill({status:200,json:{records:u.pathname.endsWith('/jobs')?[currentJob]:[],nextCursor:null}});
  if(u.pathname.startsWith('/v1/claims')){
   requests.push([req.method(),u.pathname]);
   if(req.method()==='GET'&&u.pathname.endsWith('/versions'))return route.fulfill({status:200,json:{records:versions,nextVersion:null}});
   if(req.method()==='GET'&&u.pathname==='/v1/claims')return route.fulfill({status:200,json:{records:record?[record]:[],nextCursor:null}});
   if(req.method()==='GET'){if(failDetail){failDetail=false;return route.fulfill({status:503,json:{message:'Synthetic detail outage'}});}return route.fulfill({status:200,json:{...record,sha256:'a'.repeat(64)}});}
   const key=req.headers()['idempotency-key'];keys.push(key);const body=req.postDataJSON();payloads.push(body);
   if(req.method()==='POST'){
    if(conflict){conflict=false;lost=true;currentJob={...job,revision:2,...(identityConflict?{customerId:'40000000-0000-4000-8000-000000000099'}:{})};return route.fulfill({status:409,json:{message:'Job changed',error:'REVISION_CONFLICT'}});}
    if(!record){record={id:claimId,jobId,revision:1,data:body.data,source:{revision:1,branchId:branch,customerId:job.customerId,propertyId:job.propertyId}};versions=[{number:1,action:'create',snapshot:structuredClone(record)}];failDetail=true;}
    if(!lost){lost=true;return route.abort('failed');}return route.fulfill({status:200,json:{record,versionId:'40000000-0000-4000-8000-000000000005'}});
   }
   assert.equal(req.headers()['if-match'],String(record.revision));record={...record,revision:record.revision+1,data:body.data};versions.push({number:record.revision,action:'update',snapshot:structuredClone(record)});return route.fulfill({status:200,json:{record,versionId:'40000000-0000-4000-8000-000000000006'}});
  }
  if(u.pathname.startsWith('/v1/'))return route.fulfill({status:200,json:{records:[],nextCursor:null}});
  return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();return {context,page,keys,requests,payloads};
}
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const full=await open(['scope:read','jobs:read','claims:read','claims:write']),p=full.page;
 await p.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Jobs',exact:true}).click();await p.getByRole('button',{name:'Open job',exact:true}).click();await p.getByRole('button',{name:'Open this job’s claims',exact:true}).click();
 await p.getByRole('heading',{name:'Insurance claims',exact:true,level:2}).waitFor();assert.equal(await p.getByLabel('Claim job').inputValue(),jobId);check('job details opens its own scoped claims register');
 await p.getByRole('button',{name:'New insurance claim',exact:true}).click();await p.getByLabel('Insurance carrier').fill('Synthetic carrier');await p.getByLabel('Claim reference').fill('SYNTH-CLAIM');await p.getByLabel('Loss date').fill('2026-01-01');await p.getByRole('button',{name:'Save claim',exact:true}).click();
 await p.getByRole('button',{name:'Retry same claim save',exact:true}).waitFor();await p.getByRole('button',{name:'Retry same claim save',exact:true}).click();await p.getByRole('heading',{name:'Claim saved',exact:true}).waitFor();await p.getByText('Synthetic detail outage',{exact:true}).waitFor();assert.equal(await p.getByRole('button',{name:'Save claim',exact:true}).count(),0);await p.getByRole('button',{name:'Reload saved claim',exact:true}).click();await p.getByText('Reported · revision 1',{exact:true}).waitFor();assert.equal(full.keys.length,2);assert.equal(full.keys[0],full.keys[1]);check('lost response retries once and a failed detail reload cannot create a duplicate');
 await p.getByRole('button',{name:'Edit claim',exact:true}).click();await p.getByLabel('Observed claim status').selectOption('under_review');await p.getByLabel('Claim notes').fill('Insurer status observed by staff.');await p.getByRole('button',{name:'Save claim',exact:true}).click();await p.getByText('Under review · revision 2',{exact:true}).waitFor();await p.getByText('Revision 1 · create',{exact:true}).waitFor();await p.getByText('Revision 2 · update',{exact:true}).waitFor();check('editing records an observed status and retains both versions');
 await p.setViewportSize({width:390,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await fs.mkdir(path.join(root,'artifacts/browser/phase6u'),{recursive:true});if(!process.env.ROOFUS_SKIP_BROWSER_EVIDENCE)await p.screenshot({path:path.join(root,'artifacts/browser/phase6u/claims-mobile.png'),animations:'disabled'});check('claim history fits mobile');await full.context.close();
 const stale=await open(['scope:read','jobs:read','claims:read','claims:write'],{conflictFirst:true}),sp=stale.page;await sp.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Insurance claims',exact:true}).click();await sp.getByRole('button',{name:'New insurance claim',exact:true}).click();await sp.getByLabel('Insurance carrier').fill('Synthetic carrier');await sp.getByLabel('Claim reference').fill('STALE');await sp.getByLabel('Loss date').fill('2026-01-01');await sp.getByRole('button',{name:'Save claim',exact:true}).click();await sp.getByText('The claim or job changed. Refresh and review the current record.',{exact:true}).waitFor();await sp.getByRole('button',{name:'Reload current claim and job',exact:true}).click();await sp.getByText(/Current job:.*revision 2/).waitFor();assert.equal(await sp.getByLabel('Insurance carrier').inputValue(),'Synthetic carrier');assert.equal(await sp.getByLabel('Claim reference').inputValue(),'STALE');assert.equal(await sp.getByLabel('Loss date').inputValue(),'2026-01-01');await sp.getByRole('button',{name:'Save claim',exact:true}).click();await sp.getByText('Synthetic detail outage',{exact:true}).waitFor();assert.equal(stale.payloads[0].jobRevision,1);assert.equal(stale.payloads[1].jobRevision,2);check('conflict refreshes the underlying job revision before another claim save');await stale.context.close();
 const changed=await open(['scope:read','jobs:read','claims:read','claims:write'],{conflictFirst:true,identityConflict:true}),cp=changed.page;await cp.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Insurance claims',exact:true}).click();await cp.getByRole('button',{name:'New insurance claim',exact:true}).click();await cp.getByLabel('Insurance carrier').fill('Draft carrier');await cp.getByLabel('Claim reference').fill('DRAFT');await cp.getByLabel('Loss date').fill('2026-01-01');await cp.getByRole('button',{name:'Save claim',exact:true}).click();await cp.getByRole('button',{name:'Reload current claim and job',exact:true}).click();await cp.getByText(/job customer or property changed/i).waitFor();assert.equal(await cp.getByLabel('Insurance carrier').inputValue(),'Draft carrier');assert.equal(await cp.getByRole('button',{name:'Save claim',exact:true}).isDisabled(),true);assert.equal(changed.payloads.length,1);check('changed job identity retains the draft and prevents unsafe retry');await changed.context.close();
 const restricted=await open(['scope:read','jobs:read']),q=restricted.page;await q.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Jobs',exact:true}).click();await q.getByRole('button',{name:'Open job',exact:true}).click();assert.equal(await q.getByRole('button',{name:'Open this job’s claims',exact:true}).count(),0);await q.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Insurance claims',exact:true}).click();await q.getByText('This session needs job and insurance claim read access.',{exact:true}).waitFor();assert.equal(restricted.requests.length,0);check('restricted session cannot access or fetch claim details');await restricted.context.close();
 assert.deepEqual(errors,[]);await fs.mkdir(path.join(root,'docs/rollout'),{recursive:true});if(!process.env.ROOFUS_SKIP_BROWSER_EVIDENCE)await fs.writeFile(path.join(root,'docs/rollout/phase6u-browser-verification.json'),JSON.stringify({verifiedAt:new Date().toISOString(),checks,errors,method:'Isolated browser with intercepted synthetic API; no live data'},null,2)+'\n');console.log(JSON.stringify({checks,errors}));
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
