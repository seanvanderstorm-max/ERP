import assert from 'node:assert/strict';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';

// Exercise the real purchasing screen; all account and business data are synthetic.
const origin='http://127.0.0.1:8815',root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('No database allowed');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8815});
const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`;
const branch=uid(4),identity={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[branch],grants:['scope:read','jobs:read','customers:read','properties:read','inspections:read','estimates:read','purchasing:read','purchasing:write']};
const common=n=>({id:uid(n),tenantId:identity.tenantId,entityId:identity.entityId,revision:1,createdAt:'2026-11-02T00:00:00.000Z',updatedAt:'2026-11-02T00:00:00.000Z'});
const job={...common(10),branchId:branch,customerId:uid(11),propertyId:uid(12),name:'Synthetic roof',number:'JOB-SYNTHETIC',state:'draft'};
const catalog={customers:[{...common(11),displayName:'Synthetic customer'}],properties:[{...common(12),customerId:uid(11),addressLine1:'Synthetic address',city:'Austin',stateCode:'TX',postalCode:'78701'}],jobs:[job]};
const vendors=Array.from({length:2101},(_,i)=>({...common(1000+i),branchId:branch,state:'active',data:{name:`Synthetic vendor ${i}`}}));
let browser,phase='startup',sessionCalls=[],vendorPages=[],listCalls=[];const errors=[];
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session'){
   if(phase==='purchasing'){sessionCalls.push({started:Date.now(),vendorPages:vendorPages.length});await new Promise(resolve=>setTimeout(resolve,250));}
   return route.fulfill({status:200,json:{context:identity,csrfToken:'synthetic-csrf'}});
  }
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic company'}],branches:[{id:branch,name:'Main'}]}});
  if(u.pathname==='/health')return route.fulfill({status:200,json:{status:'ok',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/workspace-catalog/check'){const kinds=JSON.parse(route.request().postData()).kinds;return route.fulfill({status:200,json:{scope:identity,fingerprints:Object.fromEntries(kinds.map(type=>[type,'a'.repeat(64)]))}});}
  if(u.pathname.startsWith('/v1/workspace-catalog/')){const kind=u.pathname.split('/').at(-1);return route.fulfill({status:200,json:{records:catalog[kind],nextCursor:null,scope:identity,catalogFingerprint:'a'.repeat(64)}});}
  if(u.pathname==='/v1/purchasing/vendors'){
   const cursor=u.searchParams.get('afterId'),start=cursor?vendors.findIndex(v=>v.id===cursor)+1:0,items=vendors.slice(start,start+100);vendorPages.push(start);listCalls.push(u.pathname);
   return route.fulfill({status:200,json:{records:items,nextCursor:start+100<vendors.length?items.at(-1).id:null}});
  }
  if(['/v1/purchasing/orders','/v1/estimates'].includes(u.pathname))listCalls.push(u.pathname);
  if(u.pathname==='/v1/purchasing/issuance-settings')return route.fulfill({status:200,json:{authorizationEnabled:false,authorities:[]}});
  if(u.pathname.startsWith('/v1/'))return route.fulfill({status:200,json:{records:[],nextCursor:null}});
  return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();phase='purchasing';
 await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Purchasing',exact:true}).click();
 await page.getByRole('heading',{name:'Vendors & purchase preparation',exact:true}).waitFor();
 assert.equal(vendorPages.length,22);assert.equal(vendorPages.at(-1),2100);
 assert.ok(listCalls.includes('/v1/purchasing/orders'));assert.ok(listCalls.includes('/v1/estimates'));
 // One shared initial generic-list check, one separate job-catalog session, and
 // one independent final check after the multi-page vendor traversal.
 assert.equal(sessionCalls.length,3,`Expected 3 sessions but observed ${sessionCalls.length}: ${JSON.stringify(sessionCalls)}`);
 assert.equal(sessionCalls.filter(x=>x.vendorPages===0).length,2,'Generic initial checks must share one in-flight request');
 assert.equal(sessionCalls.filter(x=>x.vendorPages===22).length,1,'Vendor final authorization must start after the last page');
 await page.getByRole('button',{name:'New purchase draft',exact:true}).click();await page.getByLabel('Purchasing job').selectOption(job.id);
 const selector=page.getByLabel('Purchasing vendor');await selector.selectOption(vendors.at(-1).id);assert.equal(await selector.inputValue(),vendors.at(-1).id);
 assert.equal(await selector.locator('option').count(),2102);assert.deepEqual(errors,[]);
 console.log('PASS concurrent purchase lists share their initial auth request; the final vendor check remains independent');
 console.log('PASS purchase draft selects the last of 2,101 paginated vendors');
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
