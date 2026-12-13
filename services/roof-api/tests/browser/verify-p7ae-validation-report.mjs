import assert from 'node:assert/strict';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {parseBulkCsv} from '../../../../src/lib/bulk-csv.mjs';

// Synthetic only: refuses real database and unexpected network traffic.
const origin='http://127.0.0.1:8826',root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('Unexpected database access');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8826});
const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`;
const identity={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[uid(4)],grants:['scope:read','customers:read','customers:create']},errors=[];
let browser,requests=0;
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const context=await browser.newContext({acceptDownloads:true,viewport:{width:1440,height:1000}}),page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session')return route.fulfill({status:200,json:{context:identity,csrfToken:'synthetic-csrf'}});
  if(u.pathname==='/health')return route.fulfill({status:200,json:{service:'roof-operational-api',status:'ok',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic'}],branches:[{id:identity.branchIds[0],name:'Main'}]}});
  if(u.pathname==='/v1/workspace-catalog/customers'){requests++;return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:'a'.repeat(64),records:[],nextCursor:null}});}
  if(u.pathname==='/v1/workspace-catalog/check'){requests++;return route.fulfill({status:200,json:{scope:identity,fingerprints:{customers:'a'.repeat(64)}}});}
  if(u.pathname.startsWith('/v1/')){requests++;throw Error('Unexpected protected request '+u.pathname);}return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('button',{name:'Import & export',exact:true}).click();
 const input=page.getByLabel('Choose CSV file');
 const csv='sourceId,displayName\n"PRIVATE_SECRET\nvalue",Name\n'+Array.from({length:15},()=> 'SECRET_ID,').join('\n')+'\n';
 await input.setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
 await page.getByText('15 fields need correction in your CSV.').waitFor();
 await page.getByRole('checkbox',{name:'Save a source-to-RoofUs ID crosswalk for this import'}).check();
 await page.getByText('14 source IDs need correction in your CSV.').waitFor();
 await page.getByText('Download all 29 locally detected row issues.',{exact:false}).waitFor();
 const before=requests,pending=page.waitForEvent('download');await page.getByRole('button',{name:'Download local validation issues CSV'}).click();
 const file=await pending;assert.equal(file.suggestedFilename(),'roofus-customers-local-validation-issues.csv');let text='';for await(const chunk of await file.createReadStream())text+=chunk.toString();
 const report=parseBulkCsv(text);assert.equal(report.rows.length,29);assert.deepEqual(report.headers,['data_record_number','check','issue']);assert.equal(report.rows[0][0],'2');assert.equal(report.rows.at(-1)[0],'16');assert.doesNotMatch(text,/SECRET_ID|PRIVATE_SECRET/);assert.equal(requests,before);
 await input.setInputFiles({name:'corrected.csv',mimeType:'text/csv',buffer:Buffer.from('sourceId,displayName\n001,Alice\n')});
 await page.getByText('Basic format checks passed for 1 rows.',{exact:false}).waitFor();assert.equal(await page.getByRole('button',{name:'Download local validation issues CSV'}).count(),0);assert.equal(requests,before);
 assert.deepEqual(errors,[]);await context.close();console.log('PASS all local validation issues, logical multiline records, privacy, reset and no requests');
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
