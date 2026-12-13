import assert from 'node:assert/strict';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';

const origin='http://127.0.0.1:8824',root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('Unexpected database access');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8824});
const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`;
const identity={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[uid(4)],grants:['scope:read','customers:read','customers:create']},errors=[],calls=[];
const ids=Array.from({length:150},(_,i)=>String(i).padStart(3,'0')+'\u0001'.repeat(500)+'😀');
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session')return route.fulfill({status:200,json:{context:identity,csrfToken:'synthetic-csrf'}});
  if(u.pathname==='/health')return route.fulfill({status:200,json:{service:'roof-operational-api',status:'ok',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic company'}],branches:[{id:identity.branchIds[0],name:'Main'}]}});
  if(u.pathname==='/v1/workspace-catalog/customers')return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:'a'.repeat(64),records:[],nextCursor:null}});
  if(u.pathname==='/v1/workspace-catalog/check')return route.fulfill({status:200,json:{scope:identity,fingerprints:{customers:'a'.repeat(64)}}});
  if(u.pathname==='/v1/bulk/review-receipt-overlaps'){
   const body=req.postDataJSON(),bytes=Buffer.byteLength(req.postData(),'utf8');calls.push({body,bytes});
   assert.equal(req.headers()['x-csrf-token'],'synthetic-csrf');assert.ok(body.sourceIds.length<=500);assert.ok(bytes<=200*1024);
   return route.fulfill({status:200,json:{scope:identity,kind:body.kind,results:body.sourceIds.map(sourceId=>({sourceId,status:sourceId===ids[0]?'possible_match':'no_visible_match'}))}});
  }
  if(u.pathname.startsWith('/v1/'))throw Error('Unexpected protected request '+u.pathname);return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('button',{name:'Import & export',exact:true}).click();
 const panel=page.getByRole('region',{name:'Review IDs from saved import records'});
 await panel.getByLabel('Choose CSV for saved import review').setInputFiles({name:'escaped.csv',mimeType:'text/csv',buffer:Buffer.from(['sourceId',...ids].join('\n'))});
 await panel.getByText('CSV: escaped.csv',{exact:false}).waitFor();await panel.getByRole('button',{name:'Check saved import records'}).click();
 await panel.getByText('Checked 150 rows: 1 possible matches, 149 without a visible match.',{exact:false}).waitFor();
 assert.ok(calls.length>2);assert.deepEqual(calls.flatMap(x=>x.body.sourceIds),ids);assert.deepEqual(errors,[]);
 await context.close();console.log(`PASS 150 heavily escaped IDs in ${calls.length} requests, each at most 200 KiB`);
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
