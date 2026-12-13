import assert from 'node:assert/strict';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';

// Exercise real workspace UI with isolated synthetic catalogs and no database.
const origin='http://127.0.0.1:8816',root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('No database allowed');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8816});
const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`;
const branch=uid(4),identity={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[branch],grants:['scope:read','jobs:read','customers:read','properties:read','leads:read']};
const common=n=>({id:uid(n),tenantId:identity.tenantId,entityId:identity.entityId,revision:1,createdAt:'2026-11-02T00:00:00.000Z',updatedAt:'2026-11-02T00:00:00.000Z'});
const catalog={customers:[{...common(11),displayName:'Synthetic customer'}],properties:[{...common(12),customerId:uid(11),addressLine1:'Synthetic address',city:'Austin',stateCode:'TX',postalCode:'78701'}],jobs:[]};
const leads=Array.from({length:2101},(_,i)=>({...common(1000+i),branchId:branch,customerId:uid(11),propertyId:uid(12),ownerId:identity.subject,title:`Synthetic lead ${i+1}`,source:'Referral',stageCode:'new',nextAction:'',dueDate:null}));
let browser;const errors=[];
async function open(mode){
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),pages=[],checks=[];page.setDefaultTimeout(45000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session')return route.fulfill({status:200,json:{context:identity,csrfToken:'synthetic-csrf'}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic company'}],branches:[{id:branch,name:'Main'}]}});
  if(u.pathname==='/health')return route.fulfill({status:200,json:{status:'ok',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/workspace-catalog/check'){const kinds=JSON.parse(route.request().postData()).kinds;return route.fulfill({status:200,json:{scope:identity,fingerprints:Object.fromEntries(kinds.map(kind=>[kind,'a'.repeat(64)]))}});}
  if(u.pathname.startsWith('/v1/workspace-catalog/')){const kind=u.pathname.split('/').at(-1);return route.fulfill({status:200,json:{records:catalog[kind],nextCursor:null,scope:identity,catalogFingerprint:'a'.repeat(64)}});}
  if(u.pathname==='/v1/leads-catalog/check'){checks.push(1);assert.equal(route.request().method(),'POST');return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:(mode==='final-change'?'b':'a').repeat(64)}});}
  if(u.pathname==='/v1/leads-catalog'){
   const cursor=u.searchParams.get('cursor'),start=cursor?leads.findIndex(v=>v.id===cursor)+1:0,records=leads.slice(start,start+500);assert.equal(u.searchParams.get('limit'),'500');pages.push(start);
   const fingerprint=mode==='page-change'&&start===2000?'b':'a';
   return route.fulfill({status:200,json:{records,nextCursor:start+500<leads.length?records.at(-1).id:null,scope:identity,catalogFingerprint:fingerprint.repeat(64)}});
  }
  if(u.pathname==='/v1/crm/stages')return route.fulfill({status:200,json:{records:[{code:'new',label:'New',enabled:true,position:1}]}});
  if(u.pathname==='/v1/crm/owners')return route.fulfill({status:200,json:{records:[{id:identity.subject,label:'Synthetic owner',branchIds:[branch]}]}});
  if(u.pathname.startsWith('/v1/'))return route.fulfill({status:200,json:{records:[],nextCursor:null}});
  return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Leads',exact:true}).click();
 return {context,page,pages,checks};
}
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const good=await open('stable');await good.page.getByRole('heading',{name:'Sales pipeline',exact:true}).waitFor();assert.deepEqual(good.pages,[0,500,1000,1500,2000]);assert.equal(good.checks.length,1);
 await good.page.getByLabel('Search leads').fill('Synthetic lead 2101');await good.page.getByText('Synthetic lead 2101',{exact:true}).waitFor();await good.context.close();console.log('PASS complete 2,101-lead catalog loads and the last lead is searchable');
 for(const mode of ['page-change','final-change']){
  const changed=await open(mode);await changed.page.getByRole('alert').getByText('Leads changed while loading. Refresh and try again.',{exact:true}).waitFor();
  assert.equal(await changed.page.getByRole('heading',{name:'Sales pipeline',exact:true}).count(),0);assert.equal(await changed.page.getByText('Synthetic lead 1',{exact:true}).count(),0);
  if(mode==='page-change')assert.equal(changed.checks.length,0);else assert.equal(changed.checks.length,1);
  await changed.context.close();console.log('PASS '+mode+' blocks an incomplete lead catalog');
 }
 assert.deepEqual(errors,[]);
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
