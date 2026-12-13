import assert from 'node:assert/strict';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
const origin='http://127.0.0.1:8829',root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('Unexpected database access');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8829});
const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`;
const identity={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[uid(4)],grants:['scope:read','customers:read','properties:read','jobs:read','jobs:create']},errors=[];
let browser,calls=0,mode='valid';
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const context=await browser.newContext(),page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session')return route.fulfill({status:200,json:{context:identity,csrfToken:'synthetic-csrf'}});
  if(u.pathname==='/health')return route.fulfill({status:200,json:{service:'roof-operational-api',status:'ok',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic'}],branches:[{id:identity.branchIds[0],name:'Main'}]}});
  if(/^\/v1\/workspace-catalog\/(customers|properties|jobs)$/.test(u.pathname))return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:'a'.repeat(64),records:[],nextCursor:null}});
  if(u.pathname==='/v1/workspace-catalog/check')return route.fulfill({status:200,json:{scope:identity,fingerprints:{customers:'a'.repeat(64),properties:'a'.repeat(64),jobs:'a'.repeat(64)}}});
  if(u.pathname==='/v1/bulk/review-relationships'){
   calls++;const body=req.postDataJSON();assert.equal(body.kind,'jobs');assert.ok(body.rows.length<=500);for(const row of body.rows)assert.deepEqual(Object.keys(row).sort(),['branchId','customerId','propertyId']);
   const results=body.rows.map((_,index)=>({index,status:calls===2&&index===0?'unavailable':'ready'}));
   if(mode==='malformed'&&calls===5)results[0].index=7;
   return route.fulfill({status:200,json:{scope:identity,kind:body.kind,results}});
  }
  if(u.pathname.startsWith('/v1/'))throw Error('Unexpected protected request '+u.pathname);return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('button',{name:'Import & export',exact:true}).click();
 await page.getByLabel('Record type',{exact:true}).selectOption('jobs');
 const csv=page.getByLabel('Choose CSV file');const row=[uid(4),uid(5),uid(6),'J-001','PRIVATE NAME','draft'].join(',');
 await csv.setInputFiles({name:'jobs.csv',mimeType:'text/csv',buffer:Buffer.from(['branchId,customerId,propertyId,number,name,state',...Array(1001).fill(row)].join('\n'))});
 await page.getByText('Basic format checks passed for 1,001 rows.',{exact:false}).waitFor();await page.getByRole('button',{name:'Check destination relationships'}).click();
 await page.getByText('Checked 1,001 rows: 1,000 currently available; 1 need attention.',{exact:false}).waitFor();assert.equal(calls,3);assert.equal(await page.getByText('Review data row: 501.',{exact:true}).count(),1);
 mode='malformed';await page.getByRole('button',{name:'Check destination relationships'}).click();await page.getByText('The relationship review could not be verified.').waitFor();assert.equal(await page.getByText('Checked 1,001 rows:',{exact:false}).count(),0,'failure must discard partial results');
 mode='valid';await page.getByRole('button',{name:'Check destination relationships'}).click();await page.getByText('Checked 1,001 rows:',{exact:false}).waitFor();
 await page.getByLabel('Column for Job name').selectOption('');assert.equal(await page.getByText('Checked 1,001 rows:',{exact:false}).count(),0,'mapping change clears review');
 assert.deepEqual(errors,[]);await context.close();console.log('PASS scoped relationship review, batch boundaries, failure closed and mapping reset');
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
