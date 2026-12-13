import assert from 'node:assert/strict';
import {mockCatalogPage,mockCatalogCheck} from './catalog-fixture.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
const root=path.resolve('../..'),origin='http://127.0.0.1:5196';
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const app=createApp({pool:{query(){throw Error('Unexpected database access in synthetic browser test');}},authenticate:async()=>{throw Error('Unexpected server authentication');}});await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:5196});
const job='10000000-0000-4000-8000-000000000010',customer='10000000-0000-4000-8000-000000000011',property='10000000-0000-4000-8000-000000000012',branch='10000000-0000-4000-8000-000000000013',doc='10000000-0000-4000-8000-000000000014',original='10000000-0000-4000-8000-000000000015',fresh='10000000-0000-4000-8000-000000000016';
const sha='a'.repeat(64),ts='2026-01-01T00:00:00.000Z',source={id:original,documentId:doc,number:1,filename:'evidence.pdf',mediaType:'application/pdf',byteLength:128,sha256:sha,scanState:'quarantined',createdAt:ts},next={...source,id:fresh,number:2,scanState:'clean'};
const base={subject:'20000000-0000-4000-8000-000000000001',tenantId:'10000000-0000-4000-8000-000000000001',entityId:'10000000-0000-4000-8000-000000000002',branchIds:[branch],grants:['scope:read','jobs:read','customers:read','properties:read','documents:read','documents:upload','documents:delete']};
const getContext=grants=>({...base,grants});let browser;const checks=[],errors=[];
async function open(grants=base.grants){const context=await browser.newContext({viewport:{width:1440,height:900}}),page=await context.newPage();let mode='unavailable',revision=1,attempts=[],replays=new Map();page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
 if(u.pathname==='/auth/session')return route.fulfill({status:200,json:{context:getContext(grants),csrfToken:'synthetic-csrf'}});
 if(u.pathname==='/v1/operating-records/scope')return route.fulfill({status:200,json:{entities:[{id:base.entityId,name:'Synthetic'}],branches:[{id:branch,name:'Test branch'}]}});
 if(u.pathname==='/health')return route.fulfill({status:200,json:{service:'roof-operational-api',scannerConfigured:false,realDataReady:false}});
 if(u.pathname==='/v1/workspace-catalog/check')return route.fulfill({status:200,json:mockCatalogCheck(route.request().postDataJSON().kinds,getContext(grants))});
  if(u.pathname.startsWith('/v1/workspace-catalog/')){const type=u.pathname.split('/').at(-1),rows=({customers:[{id:customer,displayName:'Synthetic customer'}],properties:[{id:property,customerId:customer,addressLine1:'One Road',city:'Austin'}],jobs:[{id:job,customerId:customer,propertyId:property,branchId:branch,number:'SCAN-1',name:'Synthetic scan job',state:'draft',revision:1}]})[type]??[];return route.fulfill({status:200,json:mockCatalogPage(u,rows,getContext(grants))});}
  if(u.pathname.startsWith('/v1/operating-records/')){const kind=u.pathname.split('/').at(-1),rows={customers:[{id:customer,displayName:'Synthetic customer'}],properties:[{id:property,customerId:customer,addressLine1:'One Road',city:'Austin'}],jobs:[{id:job,customerId:customer,propertyId:property,branchId:branch,number:'SCAN-1',name:'Synthetic scan job',state:'draft',revision:1}]}[kind]??[];return route.fulfill({status:200,json:{records:rows,nextCursor:null}});}
 const docBase=`/v1/jobs/${job}/documents`;
 if(u.pathname===docBase)return route.fulfill({status:200,json:{records:[{id:doc,jobId:job,revision}],nextCursor:null}});
 if(u.pathname===docBase+`/${doc}/versions`){return route.fulfill({status:200,json:{records:revision===1?[source]:[source,next],nextCursor:null}});}
 if(u.pathname===docBase+`/${doc}/versions/${original}/rescan`){const key=req.headers()['idempotency-key'];attempts.push({key,revision:req.headers()['if-match'],payload:req.postDataJSON()});
  if(mode==='unavailable')return route.fulfill({status:503,json:{error:'DOCUMENT_SCANNER_UNAVAILABLE',message:'Scanner unavailable'}});
  if(replays.has(key))return route.fulfill({status:200,json:replays.get(key)});
  revision=2;const result={document:{id:doc,jobId:job,revision:2},version:next,sourceVersionId:original};replays.set(key,result);
  if(mode==='lost'){mode='ready';return route.abort('failed');}return route.fulfill({status:201,json:result});}
 if(u.pathname.startsWith('/v1/'))return route.fulfill({status:200,json:{records:[],nextCursor:null}});
 return route.continue();});
 await page.goto(origin+'/workspace',{waitUntil:'domcontentloaded'});await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Jobs',exact:true}).click();await page.getByRole('button',{name:'Open job',exact:true}).click();await page.getByRole('heading',{name:'Private documents',exact:true}).waitFor();await page.getByText('Version 1 · evidence.pdf',{exact:true}).waitFor();
 return {context,page,setMode:x=>mode=x,attempts};}
try{browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const full=await open(),p=full.page;await p.getByRole('button',{name:'Rescan quarantined version',exact:true}).click();await p.getByText('The document scanner is not ready. It may be unavailable or may not have passed its required checks. No rescan version was created.',{exact:true}).waitFor();assert.equal(await p.getByText('Version 2 · evidence.pdf',{exact:true}).count(),0);assert.equal(await p.getByRole('button',{name:'Rescan quarantined version',exact:true}).isEnabled(),true);checks.push('unconfigured scanner gives definitive explanation with unchanged history');
 full.setMode('lost');await p.getByRole('button',{name:'Rescan quarantined version',exact:true}).click();await p.getByRole('button',{name:'Retry same rescan',exact:true}).waitFor();assert.equal(await p.getByRole('button',{name:'Refresh documents',exact:true}).isDisabled(),true);await p.getByRole('button',{name:'Retry same rescan',exact:true}).click();await p.getByText('Version 2 · evidence.pdf',{exact:true}).waitFor();await p.getByText('Version 1 · evidence.pdf',{exact:true}).waitFor();assert.equal(full.attempts.length,3);assert.notEqual(full.attempts[0].key,full.attempts[1].key);assert.equal(full.attempts[1].key,full.attempts[2].key);assert.equal(full.attempts[1].revision,'"1"');assert.deepEqual(full.attempts[1].payload,{});assert.equal(await p.getByRole('button',{name:'Rescan quarantined version',exact:true}).count(),0);checks.push('lost response reuses key and preserves old plus distinct new version');
 await p.setViewportSize({width:390,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);checks.push('version history fits mobile');await full.context.close();
 const restricted=await open(base.grants.filter(g=>g!=='documents:upload'));assert.equal(await restricted.page.getByRole('button',{name:'Rescan quarantined version',exact:true}).count(),0);assert.equal(await restricted.page.getByText('Version 1 · evidence.pdf',{exact:true}).count(),1);checks.push('read-only member cannot start a rescan');await restricted.context.close();
 assert.deepEqual(errors,[]);if(!process.env.ROOFUS_SKIP_BROWSER_EVIDENCE)await fs.writeFile(path.join(root,'docs/rollout/phase6s-browser-verification.json'),JSON.stringify({verifiedAt:new Date().toISOString(),checks,errors,method:'Isolated browser with synthetic intercepted API; no live data'},null,2)+'\n');console.log(JSON.stringify({checks,errors}));
}finally{await browser?.close();app.server.closeAllConnections();await app.close();}
