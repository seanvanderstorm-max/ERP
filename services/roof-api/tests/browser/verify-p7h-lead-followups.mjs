import assert from 'node:assert/strict';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';

// Mocked, synthetic records exercise the real built overview and lead screens.
const origin='http://127.0.0.1:8818',root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('No database access is allowed');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8818});
const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`;
const branch=uid(4),base={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[branch]};
const digest='a'.repeat(64);
let browser;const errors=[];
async function setup({allowed=true,failFirst=false,time=null}={}){
 const identity={...base,grants:allowed?['scope:read','leads:read']:['scope:read']},calls=[];
 const context=await browser.newContext({viewport:{width:1440,height:1000},timezoneId:'America/Chicago'}),page=await context.newPage();if(time)await page.clock.install({time:new Date(time)});page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));let attempts=0,lead;
 await page.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session')return route.fulfill({status:200,json:{context:identity,csrfToken:'synthetic-csrf'}});
  if(u.pathname==='/health')return route.fulfill({status:200,json:{service:'roof-operational-api',status:'ok',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic company'}],branches:[{id:branch,name:'Main'}]}});
  if(u.pathname==='/v1/lead-followups'){
   attempts++;calls.push(u.search);if(failFirst&&attempts===1)return route.fulfill({status:503,json:{message:'Synthetic temporary failure'}});
   const asOf=u.searchParams.get('through');assert.match(asOf,/^20\d{2}-\d\d-\d\d$/);assert.equal(u.searchParams.get('limit'),'10');
   const overdue=new Date(Date.parse(asOf+'T00:00:00Z')-86400000).toISOString().slice(0,10);
   lead={id:uid(10),tenantId:identity.tenantId,entityId:identity.entityId,branchId:branch,revision:1,title:'Synthetic follow-up lead',source:'Referral',stageCode:'new',nextAction:'Call homeowner',dueDate:overdue,qualificationNote:'',lossReason:''};
   const records=Array.from({length:10},(_,i)=>({id:uid(10+i),title:i?'Synthetic additional lead '+i:lead.title,dueDate:lead.dueDate,nextAction:lead.nextAction}));
   return route.fulfill({status:200,json:{asOf,counts:{overdue:11,dueToday:1},records,hasMore:true,scope:identity}});
  }
  if(u.pathname==='/v1/leads-catalog/check')return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:digest}});
  if(u.pathname==='/v1/leads-catalog')return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:digest,records:[lead],nextCursor:null}});
  if(u.pathname==='/v1/crm/stages')return route.fulfill({status:200,json:{records:[{code:'new',label:'New',enabled:true,position:0}]}});
  if(u.pathname==='/v1/crm/owners')return route.fulfill({status:200,json:{records:[]}});
  if(u.pathname===`/v1/crm/leads/${uid(10)}`)return route.fulfill({status:200,json:lead});
  if(u.pathname===`/v1/crm/leads/${uid(10)}/activities`)return route.fulfill({status:200,json:{records:[],nextRevision:null}});
  if(u.pathname.startsWith('/v1/'))throw Error('Unexpected protected route '+u.pathname);
  return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();return {context,page,calls};
}
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const denied=await setup({allowed:false});assert.equal(await denied.page.getByRole('heading',{name:'Lead follow-ups'}).count(),0);assert.equal(denied.calls.length,0);await denied.context.close();console.log('PASS restricted session does not request or display lead follow-ups');
 const active=await setup();await active.page.getByRole('heading',{name:'Lead follow-ups'}).waitFor();await active.page.getByText('Synthetic follow-up lead',{exact:true}).waitFor();await active.page.getByText('11',{exact:true}).waitFor();assert.equal(active.calls.length,1);
 await active.page.setViewportSize({width:390,height:844});assert.equal(await active.page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await active.page.getByRole('button',{name:'Open lead Synthetic follow-up lead',exact:true}).click();await active.page.getByRole('heading',{name:'Synthetic follow-up lead',exact:true}).waitFor();await active.context.close();console.log('PASS follow-up opens fresh lead detail and fits mobile');
 const retry=await setup({failFirst:true});await retry.page.getByText('Unable to load lead follow-ups.',{exact:true}).waitFor();assert.equal(await retry.page.getByText('Synthetic follow-up lead',{exact:true}).count(),0);await retry.page.getByRole('button',{name:'Retry follow-ups',exact:true}).click();await retry.page.getByText('Synthetic follow-up lead',{exact:true}).waitFor();assert.equal(retry.calls.length,2);await retry.context.close();console.log('PASS failed queue shows no partial results and can retry');
 const midnight=await setup({time:'2026-11-04T05:59:58.000Z'});await midnight.page.getByText('Using this device’s local date: 2026-11-03',{exact:true}).waitFor();await midnight.page.clock.fastForward(4000);await midnight.page.getByText('Using this device’s local date: 2026-11-04',{exact:true}).waitFor();assert.equal(midnight.calls.length,2);await midnight.context.close();console.log('PASS local midnight refreshes the queue for the new day');
 assert.deepEqual(errors,[]);
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
