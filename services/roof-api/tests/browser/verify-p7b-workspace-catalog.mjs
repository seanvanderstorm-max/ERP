import assert from 'node:assert/strict';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
const origin='http://127.0.0.1:8798',root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('No database allowed');}},authenticate:async()=>{throw Error('Unexpected backend request');}});await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8798});
const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`;
const branch=uid(4),identity={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[branch],grants:['scope:read','jobs:read','customers:read','properties:read']};
const common=n=>({id:uid(100+n),tenantId:identity.tenantId,entityId:identity.entityId,revision:1,createdAt:'2026-11-02T00:00:00.000Z',updatedAt:'2026-11-02T00:00:00.000Z'});
const data={customers:Array.from({length:2001},(_,i)=>({...common(i),displayName:`Customer ${i}`})),properties:Array.from({length:2001},(_,i)=>({...common(i),customerId:uid(100+i),addressLine1:`${i} Test Way`,city:'Austin',stateCode:'TX',postalCode:'78701'})),jobs:Array.from({length:5001},(_,i)=>({...common(i),branchId:branch,customerId:uid(100),propertyId:uid(100),name:`Roof ${i}`,number:`J-${i}`,state:'draft'}))};
let browser,errors=[];
async function open(mode='ok'){
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),calls=[];page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session')return route.fulfill({status:200,json:{context:identity,csrfToken:'synthetic-csrf'}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic company'}],branches:[{id:branch,name:'Main'}]}});
  if(u.pathname==='/health')return route.fulfill({status:200,json:{status:'ok',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/workspace-catalog/check'){const kinds=JSON.parse(route.request().postData()).kinds;calls.push({type:'check',kinds});return route.fulfill({status:200,json:{scope:identity,fingerprints:Object.fromEntries(kinds.map(type=>[type,mode==='recheck'&&type==='jobs'?'b'.repeat(64):'a'.repeat(64)]))}});}
  if(u.pathname.startsWith('/v1/workspace-catalog/')){
   const type=u.pathname.split('/').at(-1),records=data[type],limit=Number(u.searchParams.get('limit')),cursor=u.searchParams.get('cursor');calls.push({type,limit,cursor});
   const start=cursor?records.findIndex(r=>r.id===cursor)+1:0,items=records.slice(start,start+limit),nextCursor=start+limit<records.length?items.at(-1).id:null;
   if(type==='jobs'&&start===500)await new Promise(resolve=>setTimeout(resolve,150));
   if(mode==='deny'&&type==='jobs'&&start===500)return route.fulfill({status:403,json:{message:'Access changed'}});
   if(mode==='scope'&&type==='jobs'&&start===500)return route.fulfill({status:200,json:{records:items,nextCursor,scope:{...identity,branchIds:[]},catalogFingerprint:'a'.repeat(64)}});
   if(mode==='drift'&&type==='jobs'&&start===500)return route.fulfill({status:200,json:{records:items,nextCursor,scope:identity,catalogFingerprint:'b'.repeat(64)}});
   return route.fulfill({status:200,json:{records:items,nextCursor,scope:identity,catalogFingerprint:'a'.repeat(64)}});
  }
  if(u.pathname.startsWith('/v1/'))return route.fulfill({status:200,json:{records:[],nextCursor:null}});return route.continue();
 });
 await page.goto(origin+'/workspace');return {page,context,calls};
}
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const good=await open(),p=good.page;await p.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();
 assert.ok(good.calls.filter(x=>x.type==='jobs'&&x.limit===500).length>=11);assert.equal(good.calls.filter(x=>x.type==='check').length,1);
 await p.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Jobs',exact:true}).click();await p.getByText('Showing 1–50 of 5,001 loaded records').waitFor();
 assert.equal(await p.getByRole('button',{name:'Open job'}).count(),50);await p.getByRole('button',{name:'Last page'}).click();await p.getByText('Showing 5001–5001 of 5,001 loaded records').waitFor();await p.getByText('Roof 5000',{exact:true}).waitFor();
 await p.getByRole('button',{name:'Open job'}).click();await p.getByRole('heading',{name:'Job details',exact:true}).waitFor();await p.getByText('Number J-5000 · draft').waitFor();console.log('PASS 2,001 customers and properties plus 5,001 jobs load and last job opens');
 await p.setViewportSize({width:390,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await good.context.close();console.log('PASS workspace remains usable on mobile');
 for(const mode of ['deny','scope','drift','recheck']){const f=await open(mode),q=f.page;await q.getByRole('heading',{name:mode==='deny'||mode==='scope'?'Workspace access is restricted':'Workspace unavailable',exact:true}).waitFor();assert.equal(await q.getByText('Roof 0',{exact:true}).count(),0);assert.equal(await q.getByRole('heading',{name:'Your workspace',exact:true}).count(),0);await f.context.close();}console.log('PASS scope change, denial and catalog changes do not publish partial data');
 assert.deepEqual(errors,[]);
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
