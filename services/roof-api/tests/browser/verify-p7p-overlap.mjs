import assert from 'node:assert/strict';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';

const origin='http://127.0.0.1:8820',root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('Unexpected database access');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8820});
const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`,identity={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[uid(4)],grants:['scope:read','customers:read']},errors=[],calls=[];
const walk=mappings=>({format:'roofus-source-crosswalk-v1',kind:'customers',fileSha256:'b'.repeat(64),tenantId:identity.tenantId,entityId:identity.entityId,mappings});
const selected=walk([{sourceId:' 001 ',destinationId:uid(10)},{sourceId:'002',destinationId:uid(11)}]);
let browser,changed=false;
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session')return route.fulfill({status:200,json:{context:identity,csrfToken:'synthetic-csrf'}});
  if(u.pathname==='/health')return route.fulfill({status:200,json:{service:'roof-operational-api',status:'ok',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic company'}],branches:[{id:identity.branchIds[0],name:'Main'}]}});
  if(u.pathname==='/v1/workspace-catalog/customers'){calls.push('customers');return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:'a'.repeat(64),records:[{id:uid(10),tenantId:identity.tenantId,entityId:identity.entityId,revision:1,disabledAt:null},{id:uid(11),tenantId:identity.tenantId,entityId:identity.entityId,revision:1,disabledAt:'2026-01-01T00:00:00Z'}],nextCursor:null}});}
  if(u.pathname==='/v1/workspace-catalog/check'){calls.push('check');assert.doesNotMatch(req.postData()??'',/001|002|private/);return route.fulfill({status:200,json:{scope:identity,fingerprints:{customers:(changed?'b':'a').repeat(64)}}});}
  if(u.pathname.startsWith('/v1/'))throw Error('Unexpected protected request '+u.pathname);return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('button',{name:'Import & export',exact:true}).click();calls.length=0;
 const panel=page.getByRole('region',{name:'Check for IDs in prior imports'});
 await panel.getByLabel('Choose candidate CSV for prior import check').setInputFiles({name:'candidate.csv',mimeType:'text/csv',buffer:Buffer.from('sourceId\n 001 \n\"\"\n002\nnew\n')});
 await panel.getByLabel('Choose prior crosswalks for prior import check').setInputFiles({name:'prior.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(selected))});
 await panel.getByLabel('Original record ID column for prior import check').selectOption('0');assert.equal(await panel.getByRole('button',{name:'Check selected imports'}).isDisabled(),true);
 await panel.getByRole('checkbox',{name:'I intend to compare IDs from the same source account.'}).check();await panel.getByRole('button',{name:'Check selected imports'}).click();
 await panel.getByText('Checked 4 rows: 3 need review or have a selected match; 1 have no selected match and no other flagged issue',{exact:false}).waitFor();
 assert.equal(await panel.getByText('Data row 1: Found in a selected crosswalk',{exact:true}).count(),1);assert.equal(await panel.getByText('Data row 2: Invalid original ID',{exact:true}).count(),1);assert.equal(await panel.getByText('Data row 3: Listed in a selected crosswalk; Target unavailable',{exact:true}).count(),1);assert.deepEqual(calls,['customers','check']);
 const extra=walk([{sourceId:' 001 ',destinationId:uid(11)},{sourceId:'other',destinationId:uid(10)}]);
 await panel.getByLabel('Choose prior crosswalks for prior import check').setInputFiles([{name:'one.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(selected))},{name:'two.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(extra))}]);
 await panel.getByLabel('Choose candidate CSV for prior import check').setInputFiles({name:'candidate.csv',mimeType:'text/csv',buffer:Buffer.from('sourceId\n 001 \nnew\nnew\n')});
 await panel.getByLabel('Original record ID column for prior import check').selectOption('0');await panel.getByRole('checkbox',{name:'I intend to compare IDs from the same source account.'}).check();await panel.getByRole('button',{name:'Check selected imports'}).click();
 await panel.getByText('Data row 1: Conflicting mappings; Multiple original IDs share a target; Target unavailable',{exact:true}).waitFor();
 assert.equal(await panel.getByText('Data row 2: No match in selected crosswalks; Repeated ID in this CSV',{exact:true}).count(),1);
 assert.equal(await panel.getByText('Checked 3 rows: 3 need review or have a selected match; 0 have no selected match and no other flagged issue',{exact:false}).count(),1);
 changed=true;await panel.getByRole('button',{name:'Check selected imports'}).click();await panel.getByRole('alert').waitFor();assert.equal(await panel.getByText('Checked 3 rows:',{exact:false}).count(),0);
 changed=false;identity.grants.push('claims:read');await page.getByRole('button',{name:'Refresh workspace'}).click();await panel.getByRole('heading',{name:'Check for IDs in prior imports'}).waitFor();assert.equal(await panel.getByText('Candidate CSV:',{exact:false}).count(),0);
 assert.deepEqual(errors,[]);await context.close();console.log('PASS prior-import overlap labels, unavailable/invalid rows, scope and catalog changes; files stayed local');
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
