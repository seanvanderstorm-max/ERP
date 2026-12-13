import assert from 'node:assert/strict';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';

// Synthetic catalog and local files only; no real company data or writes.
const origin='http://127.0.0.1:8820',root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('Unexpected database access');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8820});
const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`,identity={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[uid(4)],grants:['scope:read','customers:read']},errors=[],calls=[];
const crosswalk={format:'roofus-source-crosswalk-v1',kind:'customers',fileSha256:'b'.repeat(64),tenantId:identity.tenantId,entityId:identity.entityId,mappings:[{sourceId:' 001 ',destinationId:uid(10)},{sourceId:'002',destinationId:uid(11)}]};
let browser,disabled=false,changed=false;
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session')return route.fulfill({status:200,json:{context:identity,csrfToken:'synthetic-csrf'}});
  if(u.pathname==='/health')return route.fulfill({status:200,json:{service:'roof-operational-api',status:'ok',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic company'}],branches:[{id:identity.branchIds[0],name:'Main'}]}});
  if(u.pathname==='/v1/workspace-catalog/customers'){calls.push('catalog');return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:'a'.repeat(64),records:[10,11].map(n=>({id:uid(n),tenantId:identity.tenantId,entityId:identity.entityId,revision:1,disabledAt:disabled&&n===10?'2026-01-01T00:00:00Z':null})),nextCursor:null}});}
  if(u.pathname==='/v1/workspace-catalog/check'){calls.push('check');return route.fulfill({status:200,json:{scope:identity,fingerprints:{customers:(changed?'c':'a').repeat(64)}}});}
  if(u.pathname.startsWith('/v1/'))throw Error('Unexpected protected request '+u.pathname);
  return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('button',{name:'Import & export',exact:true}).click();calls.length=0;
 const panel=page.getByRole('region',{name:'Review property customer links'});await panel.getByRole('heading',{name:'Review property customer links'}).waitFor();
 await panel.getByLabel('Choose property CSV for relationship review').setInputFiles({name:'properties.csv',mimeType:'text/csv',buffer:Buffer.from('customer_ref,address\n 001 ,First\n002,Second\nmissing,Third\n')});
 await panel.getByLabel('Choose customer crosswalk JSON for relationship review').setInputFiles({name:'customers.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(crosswalk))});
 await panel.getByLabel('Original customer ID column for relationship review').selectOption('0');assert.deepEqual(calls,[]);
 await panel.getByRole('button',{name:'Review customer links'}).click();await panel.getByText('Checked 3 property rows: 2 matched; 1 need attention.',{exact:false}).waitFor();
 assert.equal(await panel.getByText('No customer mapping was found.',{exact:false}).count(),1);assert.equal(await panel.getByText(uid(10),{exact:true}).count(),1);assert.deepEqual(calls,['catalog','check']);
 disabled=true;await panel.getByRole('button',{name:'Review customer links'}).click();await panel.getByRole('alert').getByText('A mapped customer is missing or unavailable.').waitFor();assert.equal(await panel.getByText('Checked 3 property rows:',{exact:false}).count(),0);
 disabled=false;changed=true;await panel.getByRole('button',{name:'Review customer links'}).click();await panel.getByRole('alert').waitFor();assert.equal(await panel.getByText('Checked 3 property rows:',{exact:false}).count(),0);
 changed=false;identity.grants.push('claims:read');await page.getByRole('button',{name:'Refresh workspace'}).click();await panel.getByRole('heading',{name:'Review property customer links'}).waitFor();
 assert.equal(await panel.getByText('Property CSV:',{exact:false}).count(),0);assert.equal(await panel.getByText('Customer crosswalk:',{exact:false}).count(),0);assert.equal(await panel.getByText('Checked 3 property rows:',{exact:false}).count(),0);
 assert.deepEqual(errors,[]);await context.close();console.log('PASS read-only property relationship review, missing IDs, current access, scope recheck and clear');
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
