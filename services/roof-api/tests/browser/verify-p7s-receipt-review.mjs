import assert from 'node:assert/strict';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';

const origin='http://127.0.0.1:8822',root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('Unexpected database access');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8822});
const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`,identity={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[uid(4)],grants:['scope:read','customers:read','customers:create']},errors=[],calls=[];
let browser,fail=false;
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
   const body=req.postDataJSON();calls.push(body);assert.equal(req.headers()['x-csrf-token'],'synthetic-csrf');assert.deepEqual(Object.keys(body).sort(),['kind','sourceIds']);assert.ok(body.sourceIds.length<=500);
   if(fail&&calls.length===2)return route.fulfill({status:503,json:{message:'The receipt review is too large to complete.'}});
   return route.fulfill({status:200,json:{scope:identity,kind:body.kind,results:body.sourceIds.map(sourceId=>({sourceId,status:sourceId===' 001 '?'possible_match':'no_visible_match'}))}});
  }
  if(u.pathname.startsWith('/v1/'))throw Error('Unexpected protected request '+u.pathname);return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('button',{name:'Import & export',exact:true}).click();
 const panel=page.getByRole('region',{name:'Review IDs from saved import records'});
 const csv=['sourceId',' 001 ',' 001 ',...Array.from({length:600},(_,i)=>'id'+i)].join('\n');
 await panel.getByLabel('Choose CSV for saved import review').setInputFiles({name:'candidate.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
 await panel.getByText('CSV: candidate.csv',{exact:false}).waitFor();await panel.getByRole('button',{name:'Check saved import records'}).click();
 await panel.getByText('Checked 602 rows: 2 possible matches, 600 without a visible match.',{exact:false}).waitFor();
 assert.deepEqual(calls.map(c=>c.sourceIds.length),[500,101]);assert.equal(calls[0].sourceIds[0],' 001 ');
 await panel.getByRole('button',{name:'Next results'}).click();assert.equal(await panel.getByText('Page 2 of 7',{exact:true}).count(),1);
 await panel.getByLabel('Original ID column for saved import review').selectOption('');assert.equal(await panel.getByText('Checked 602 rows:',{exact:false}).count(),0);
 await panel.getByLabel('Original ID column for saved import review').selectOption('0');calls.length=0;fail=true;await panel.getByRole('button',{name:'Check saved import records'}).click();await panel.getByRole('alert').waitFor();
 assert.equal(await panel.getByText('Checked 602 rows:',{exact:false}).count(),0);assert.equal(calls.length,2);
 identity.grants.push('claims:read');await page.getByRole('button',{name:'Refresh workspace'}).click();await panel.getByRole('heading',{name:'Review IDs from saved import records'}).waitFor();assert.equal(await panel.getByText('CSV: candidate.csv',{exact:false}).count(),0);
 assert.deepEqual(errors,[]);await context.close();console.log('PASS receipt overlap exact IDs, 601 distinct IDs in 2 requests, pagination, partial failure and scope reset');
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
