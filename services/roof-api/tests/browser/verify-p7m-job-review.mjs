import assert from 'node:assert/strict';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';

// Synthetic, read-only catalogs and browser-local files; no company data.
const origin='http://127.0.0.1:8820',root=path.resolve('../..');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('Unexpected database access');}},authenticate:async()=>{throw Error('Unexpected backend request');}});
await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8820});
const uid=n=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`,identity={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[uid(4)],grants:['scope:read','customers:read','properties:read']},errors=[],calls=[];
const walk=(kind,mappings)=>({format:'roofus-source-crosswalk-v1',kind,fileSha256:'b'.repeat(64),tenantId:identity.tenantId,entityId:identity.entityId,mappings});
const customers=walk('customers',[{sourceId:' 001 ',destinationId:uid(10)},{sourceId:'002',destinationId:uid(11)}]);
const properties=walk('properties',[{sourceId:'PROP-A',destinationId:uid(20)},{sourceId:'PROP-B',destinationId:uid(21)}]);
let browser,disabled=false,changed=false;
try{
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
  if(u.pathname==='/auth/session')return route.fulfill({status:200,json:{context:identity,csrfToken:'synthetic-csrf'}});
  if(u.pathname==='/health')return route.fulfill({status:200,json:{service:'roof-operational-api',status:'ok',scannerConfigured:false,realDataReady:false}});
  if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:identity.entityId,name:'Synthetic company'}],branches:[{id:identity.branchIds[0],name:'Main'}]}});
  if(u.pathname==='/v1/workspace-catalog/customers'){calls.push('customers');return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:'a'.repeat(64),records:[10,11].map(n=>({id:uid(n),tenantId:identity.tenantId,entityId:identity.entityId,revision:1,disabledAt:disabled&&n===10?'2026-01-01T00:00:00Z':null})),nextCursor:null}});}
  if(u.pathname==='/v1/workspace-catalog/properties'){calls.push('properties');return route.fulfill({status:200,json:{scope:identity,catalogFingerprint:'b'.repeat(64),records:[20,21].map(n=>({id:uid(n),tenantId:identity.tenantId,entityId:identity.entityId,revision:1,customerId:uid(n===20?10:11)})),nextCursor:null}});}
  if(u.pathname==='/v1/workspace-catalog/check'){calls.push('check');assert.doesNotMatch(req.postData()??'',/PROP-A|001/);return route.fulfill({status:200,json:{scope:identity,fingerprints:{customers:(changed?'c':'a').repeat(64),properties:'b'.repeat(64)}}});}
  if(u.pathname.startsWith('/v1/'))throw Error('Unexpected protected request '+u.pathname);
  return route.continue();
 });
 await page.goto(origin+'/workspace');await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('button',{name:'Import & export',exact:true}).click();calls.length=0;
 const panel=page.getByRole('region',{name:'Review job customer and property links'});await panel.getByRole('heading',{name:'Review job customer and property links'}).waitFor();
 await panel.getByLabel('Choose job CSV for relationship review').setInputFiles({name:'jobs.csv',mimeType:'text/csv',buffer:Buffer.from('customer_ref,property_ref\n 001 ,PROP-A\n 001 ,PROP-B\nmissing,PROP-A\n')});
 await panel.getByLabel('Choose customer crosswalk JSON for job review').setInputFiles({name:'customers.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(customers))});
 await panel.getByLabel('Choose property crosswalk JSON for job review').setInputFiles({name:'properties.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(properties))});
 await panel.getByLabel('Original customer ID column for job review').selectOption('0');await panel.getByLabel('Original property ID column for job review').selectOption('1');assert.deepEqual(calls,[]);
 await panel.getByRole('button',{name:'Review job links'}).click();await panel.getByText('Checked 3 job rows: 1 matched; 2 need attention.',{exact:false}).waitFor();
 assert.deepEqual(calls,['customers','properties','check']);assert.equal(await panel.getByText(uid(21),{exact:true}).count(),1);
 disabled=true;await panel.getByRole('button',{name:'Review job links'}).click();await panel.getByText('Checked 3 job rows:',{exact:false}).waitFor();assert.equal(await panel.getByText('Checked 3 job rows: 0 matched;', {exact:false}).count(),1);
 disabled=false;changed=true;await panel.getByRole('button',{name:'Review job links'}).click();await panel.getByRole('alert').waitFor();assert.equal(await panel.getByText('Checked 3 job rows:',{exact:false}).count(),0);
 changed=false;const longCsv='customer_ref,property_ref\n'+Array(11).fill(' 001 ,PROP-A').join('\n')+'\n 001 ,PROP-B\n';await panel.getByLabel('Choose job CSV for relationship review').setInputFiles({name:'many.csv',mimeType:'text/csv',buffer:Buffer.from(longCsv)});
 await panel.getByLabel('Original customer ID column for job review').selectOption('0');await panel.getByLabel('Original property ID column for job review').selectOption('1');await panel.getByRole('button',{name:'Review job links'}).click();await panel.getByText('Job row 12: Mapped property belongs to a different customer.',{exact:true}).waitFor();
 identity.grants.push('claims:read');await page.getByRole('button',{name:'Refresh workspace'}).click();await panel.getByRole('heading',{name:'Review job customer and property links'}).waitFor();assert.equal(await panel.getByText('Job CSV:',{exact:false}).count(),0);assert.equal(await panel.getByText('Property crosswalk:',{exact:false}).count(),0);
 assert.deepEqual(errors,[]);await context.close();console.log('PASS read-only job relationship review, crosswalks, mismatch, scope and fingerprint checks');
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
