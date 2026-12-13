import assert from 'node:assert/strict';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';

// Exercise the real purchasing form with a paginated synthetic supplier catalog.
const origin='http://127.0.0.1:8805',root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('No database allowed');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8805});
const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`;
const branch=uid(4),identity={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[branch],grants:['scope:read','jobs:read','customers:read','properties:read','inspections:read','estimates:read','purchasing:read','purchasing:write']};
const common=n=>({id:uid(n),tenantId:identity.tenantId,entityId:identity.entityId,revision:1,createdAt:'2026-11-02T00:00:00.000Z',updatedAt:'2026-11-02T00:00:00.000Z'});
const job={...common(10),branchId:branch,customerId:uid(11),propertyId:uid(12),name:'Synthetic roof',number:'JOB-SYNTHETIC',state:'draft'};
const catalog={customers:[{...common(11),displayName:'Synthetic customer'}],properties:[{...common(12),customerId:uid(11),addressLine1:'Synthetic address',city:'Austin',stateCode:'TX',postalCode:'78701'}],jobs:[job]};
const vendors=Array.from({length:2101},(_,i)=>({...common(1000+i),branchId:branch,state:'active',data:{name:`Synthetic vendor ${i}`}}));
let browser;const errors=[];
async function open(failPage=false){
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),calls=[];page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session')return route.fulfill({status:200,json:{context:identity,csrfToken:'synthetic-csrf'}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic company'}],branches:[{id:branch,name:'Main'}]}});
  if(u.pathname==='/health')return route.fulfill({status:200,json:{status:'ok',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/workspace-catalog/check'){const kinds=JSON.parse(route.request().postData()).kinds;return route.fulfill({status:200,json:{scope:identity,fingerprints:Object.fromEntries(kinds.map(type=>[type,'a'.repeat(64)]))}});}
  if(u.pathname.startsWith('/v1/workspace-catalog/')){const kind=u.pathname.split('/').at(-1);return route.fulfill({status:200,json:{records:catalog[kind],nextCursor:null,scope:identity,catalogFingerprint:'a'.repeat(64)}});}
  if(u.pathname==='/v1/purchasing/vendors'){
   const cursor=u.searchParams.get('afterId'),start=cursor?vendors.findIndex(v=>v.id===cursor)+1:0,items=vendors.slice(start,start+100);calls.push({start,cursor});
   if(failPage&&start===2000)return route.fulfill({status:503,json:{message:'Synthetic later-page failure'}});
   return route.fulfill({status:200,json:{records:items,nextCursor:start+100<vendors.length?items.at(-1).id:null}});
  }
  if(u.pathname==='/v1/purchasing/issuance-settings')return route.fulfill({status:200,json:{authorizationEnabled:false,authorities:[]}});
  if(u.pathname.startsWith('/v1/'))return route.fulfill({status:200,json:{records:[],nextCursor:null}});
  return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Purchasing',exact:true}).click();return {context,page,calls};
}
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const good=await open();await good.page.getByRole('heading',{name:'Vendors & purchase preparation',exact:true}).waitFor();assert.equal(good.calls.length,22);assert.equal(good.calls.at(-1).start,2100);
 await good.page.getByRole('button',{name:'New purchase draft',exact:true}).click();await good.page.getByLabel('Purchasing job').selectOption(job.id);const selector=good.page.getByLabel('Purchasing vendor');await selector.selectOption(vendors.at(-1).id);assert.equal(await selector.inputValue(),vendors.at(-1).id);assert.equal(await selector.locator('option').count(),2102);await good.context.close();console.log('PASS purchase draft selects the last of 2,101 paginated vendors');
 const fail=await open(true);await fail.page.getByText('Synthetic later-page failure',{exact:true}).waitFor();assert.equal(await fail.page.getByRole('button',{name:'New purchase draft',exact:true}).count(),0);await fail.context.close();console.log('PASS failed later page does not display partial purchasing selector');
 assert.deepEqual(errors,[]);
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
