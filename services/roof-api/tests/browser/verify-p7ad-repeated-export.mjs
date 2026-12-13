import assert from 'node:assert/strict';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';

const origin='http://127.0.0.1:8824',root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('Unexpected database access');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8824});
const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`;
const identity={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[uid(4)],grants:['scope:read','customers:read','customers:create']},errors=[];
let browser,requests=0,denySession=false,holdSession=false,releaseSession;
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session'){
   if(holdSession){holdSession=false;await new Promise(resolve=>{releaseSession=resolve;});}
   if(denySession)return route.fulfill({status:403,json:{error:'Forbidden'}});
   return route.fulfill({status:200,json:{context:identity,csrfToken:'synthetic-csrf'}});
  }
  if(u.pathname==='/health')return route.fulfill({status:200,json:{service:'roof-operational-api',status:'ok',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic'}],branches:[{id:identity.branchIds[0],name:'Main'}]}});
  if(u.pathname==='/v1/workspace-catalog/customers')return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:'a'.repeat(64),records:[],nextCursor:null}});
  if(u.pathname==='/v1/workspace-catalog/check')return route.fulfill({status:200,json:{scope:identity,fingerprints:{customers:'a'.repeat(64)}}});
  if(u.pathname==='/v1/bulk/review-receipt-overlaps'){requests++;const body=req.postDataJSON();return route.fulfill({status:200,json:{scope:identity,kind:body.kind,results:body.sourceIds.map(sourceId=>({sourceId,status:sourceId===' 001 雪 '?'possible_match':'no_visible_match'}))}});}
  if(u.pathname.startsWith('/v1/'))throw Error('Unexpected protected request '+u.pathname);return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('button',{name:'Import & export',exact:true}).click();
 const panel=page.getByRole('region',{name:'Review IDs from saved import records'});
 const readDownload=async label=>{const next=page.waitForEvent('download');await panel.getByRole('button',{name:label,exact:true}).click();const download=await next,stream=await download.createReadStream(),chunks=[];for await(const chunk of stream)chunks.push(chunk);return {download,body:Buffer.concat(chunks).toString('utf8')};};
 const rows=[' 001 雪 ',...Array.from({length:205},(_,i)=>`id-${i}`),' 001 雪 '];
 await panel.getByLabel('Choose CSV for saved import review').setInputFiles({name:'find.csv',mimeType:'text/csv',buffer:Buffer.from(['sourceId',...rows].join('\n'))});
 await panel.getByText('CSV: find.csv',{exact:false}).waitFor();await panel.getByRole('button',{name:'Check saved import records'}).click();
 await panel.getByText('Checked 207 rows:',{exact:false}).waitFor();const before=requests;
 const input=panel.getByLabel('Exact original ID to find');await input.fill(' 001 雪 ');
 await panel.getByText('2 matching rows in this view.',{exact:true}).waitFor();
 await panel.getByRole('button',{name:'Find first matching row'}).click();
 await panel.getByText('2 matching rows in this view; showing 1 of 2.',{exact:true}).waitFor();
 assert.equal(await panel.locator('tr[aria-current="true"]').innerText().then(s=>s.includes('2')),true);
 await panel.getByRole('button',{name:'Find next matching row'}).click();
 assert.equal(await panel.getByText('Page 3 of 3',{exact:true}).count(),1);
 assert.match(await panel.locator('tr[aria-current="true"]').innerText(),/208/);
 await panel.getByRole('button',{name:'Find next matching row'}).click();assert.equal(await panel.getByText('Page 1 of 3',{exact:true}).count(),1);
 await input.fill('id-125');await panel.getByText('1 matching row in this view.',{exact:true}).waitFor();
 await panel.getByRole('button',{name:'Find first matching row'}).click();
 const target=panel.locator('tr[aria-current="true"]');assert.match(await target.innerText(),/id-125/);
 assert.equal(await target.evaluate(el=>document.activeElement===el),true,'first singleton search focuses matching row');
 await panel.getByRole('button',{name:'Find next matching row'}).click();
 assert.equal(await target.evaluate(el=>document.activeElement===el),true,'cycling a singleton refocuses matching row');
 await panel.getByRole('button',{name:'Find next matching row'}).click();
 assert.equal(await target.evaluate(el=>document.activeElement===el),true,'repeated singleton cycles refocus matching row');
 await input.fill('001 雪');await panel.getByText('No matching rows in this view.',{exact:true}).waitFor();
 await panel.getByLabel('Filter saved import review results').selectOption('possible_match');assert.equal(await input.inputValue(),'');
 await input.fill(' 001 雪 ');await panel.getByText('2 matching rows in this view.',{exact:true}).waitFor();
 const repeated=panel.getByLabel('Show only repeated original IDs');
 await repeated.check();assert.equal(await input.inputValue(),'','changing display resets the finder');
 await panel.getByText('Showing 2 of 207 reviewed rows.',{exact:true}).waitFor();
 const subset=await readDownload('Download repeated-ID view JSON'),report=JSON.parse(subset.body);
 assert.match(subset.download.suggestedFilename(),/repeated-ids-possible-match-partial-review/);
 assert.equal(report.selection,'possible_match');assert.equal(report.repeatedOnly,true);assert.equal(report.includedCount,2);assert.equal(report.totalReviewed,207);assert.deepEqual(report.rows.map(r=>r.sourceId),[' 001 雪 ',' 001 雪 ']);
 const csv=await readDownload('Download repeated-ID view CSV');assert.match(csv.body,/repeated_only/);assert.match(csv.body,/partial report/);
 await input.fill(' 001 雪 ');await panel.getByText('2 matching rows in this view.',{exact:true}).waitFor();
 await panel.getByLabel('Filter saved import review results').selectOption('no_visible_match');assert.equal(await input.inputValue(),'');
 await panel.getByText('Showing 0 of 207 reviewed rows.',{exact:true}).waitFor();
 assert.equal(await panel.getByRole('button',{name:'Download repeated-ID view JSON'}).isDisabled(),true);
 await panel.getByText('Filtered reports are partial: they include all 205 rows in this status',{exact:false}).waitFor();
 const filtered=JSON.parse((await readDownload('Download filtered review JSON')).body);assert.equal(filtered.includedCount,205);assert.equal(filtered.rows.length,205);assert.equal(filtered.selection,'no_visible_match');
 const full=JSON.parse((await readDownload('Download exact review JSON')).body);assert.equal(full.rows.length,207);
 await panel.getByLabel('Choose CSV for saved import review').setInputFiles({name:'many-repeats.csv',mimeType:'text/csv',buffer:Buffer.from(['sourceId',...Array(102).fill(' 001 雪 '),' 001 雪','unique'].join('\n'))});
 assert.equal(await repeated.count(),0,'choosing a new file clears prior results');
 await panel.getByRole('button',{name:'Check saved import records'}).click();await panel.getByText('Checked 104 rows:',{exact:false}).waitFor();
 assert.equal(await repeated.isChecked(),false,'new review resets repeated view');await repeated.check();
 await panel.getByText('Showing 102 of 104 reviewed rows.',{exact:true}).waitFor();
 holdSession=true;const waiting=page.waitForEvent('download');await panel.getByRole('button',{name:'Download repeated-ID view JSON'}).click();
 await expectWait(()=>typeof releaseSession==='function');
 assert.equal(await panel.getByLabel('Filter saved import review results').isDisabled(),true);assert.equal(await repeated.isDisabled(),true);
 releaseSession();const waitingDownload=await waiting,stream=await waitingDownload.createReadStream(),chunks=[];for await(const chunk of stream)chunks.push(chunk);
 const multi=JSON.parse(Buffer.concat(chunks).toString('utf8'));assert.equal(multi.selection,'all');assert.equal(multi.includedCount,102);assert.equal(multi.totalReviewed,104);assert.equal(multi.rows.length,102);
 await input.fill(' 001 雪 ');await panel.getByText('102 matching rows in this view.',{exact:true}).waitFor();
 await panel.getByRole('button',{name:'Find first matching row'}).click();for(let i=0;i<100;i++)await panel.getByRole('button',{name:'Find next matching row'}).click();
 assert.equal(await panel.getByText('Page 2 of 2',{exact:true}).count(),1);assert.match(await panel.locator('tr[aria-current="true"]').innerText(),/102/);
 await repeated.uncheck();assert.equal(await input.inputValue(),'','disabling repeated view resets the finder');assert.equal(await panel.getByText('Page 1 of 2',{exact:true}).count(),1);
 assert.equal(requests,before+1,'display controls and downloads must not trigger a review request');
 await repeated.check();denySession=true;const denied=page.waitForEvent('download',{timeout:1200}).then(()=>false,()=>true);await panel.getByRole('button',{name:'Download repeated-ID view JSON'}).click();assert.equal(await denied,true,'denied access must not download a report');
 assert.deepEqual(errors,[]);await context.close();console.log('PASS repeated-ID partial exports, authorization, cross-page results and unchanged full/status reports');
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}

async function expectWait(condition){for(let i=0;i<100;i++){if(condition())return;await new Promise(resolve=>setTimeout(resolve,20));}throw Error('Timed out waiting for authorization request');}
