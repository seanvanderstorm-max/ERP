import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'file:///C:/Users/Sean/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';

// Synthetic read-only API fixture: exercises the actual workspace without a database.
const entry=`
import React from 'react';
import {createRoot} from 'react-dom/client';
import Workspace from './src/PayablesWorkspace.jsx';
const rows=Array.from({length:100},(_,i)=>({accountCode:'EXP-'+i,debitCents:'100',creditCents:'0',component:'base'}));
const packet={engine:'synthetic-history',basisSha256:'b'.repeat(64),retainedPrivateEvidence:{sentinel:'FULL-EVIDENCE-RETAINED',nested:Array.from({length:100},()=>({description:'Synthetic immutable allocation evidence '.repeat(100)}))},calculation:{ready:true,rows,checks:[],totalCents:'10000',sourceTotalCents:'10000',disputedCents:'0',unpreparedUndisputedCents:'0',debitCents:'10000',creditCents:'10000',balanced:true,vendorName:'Synthetic supplier',reference:'HISTORY-1',documentDate:'2026-10-20',accountingDate:'2026-10-20',terms:'Synthetic terms'}};
const accepted={id:'synthetic-payable',kind:'bill',state:'accepted',revision:1,data:{title:'Synthetic accepted supplier bill',notes:'Original accepted facts'},packet};
const record={...accepted,state:'draft',revision:251,effectiveRevision:1,effectiveRecord:accepted,sha256:'c'.repeat(64),preparedBy:'preparer'};
const versions=Array.from({length:250},(_,i)=>({id:'version-'+i,number:i+1,action:'update',reason:'Retained synthetic version',snapshot:{...accepted,data:{...accepted.data,title:'Retained bill '+(i+1)}},snapshotSha256:'d'.repeat(64)}));
const api={payableRecords:async()=>[record],list:async()=>[],payableRecord:async()=>record,payableVersions:async()=>versions};
const ctx={subject:'reader',grants:['payables:read','finance:entity']};
createRoot(document.getElementById('root')).render(React.createElement(Workspace,{api,ctx,onFailure:e=>{throw e;}}));
`;
const bundle=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'jsx'},bundle:true,write:false,format:'iife',platform:'browser',define:{'process.env.NODE_ENV':'"production"'}});
let browser;
try{
  browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const page=await browser.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<!doctype html><div id="root"></div>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.getByRole('button',{name:'Open payable record',exact:true}).click();
  const history=page.locator('.crm-history');
  await history.locator('li').first().waitFor();
  assert.equal(await history.locator('li').count(),250);
  assert.equal(await history.locator('.receipt-line').count(),0);
  assert.ok((await history.innerHTML()).length<90000,'250-version history shell must remain below 90 KB');
  assert.equal(await page.locator('.receipt-line').count(),100,'Only current record facts mount initially');
  const first=history.locator('li').first(),second=history.locator('li').nth(1);
  await first.locator('summary').first().click();
  await first.locator('.receipt-line').first().waitFor();
  assert.equal(await first.locator('.receipt-line').count(),100);
  assert.equal(await second.locator('.receipt-line').count(),0);
  await first.getByText('Inspect pinned payable evidence',{exact:true}).click();
  await page.evaluate(()=>{
    const create=URL.createObjectURL.bind(URL);
    URL.createObjectURL=blob=>{window.exportedEvidence=blob;return create(blob);};
  });
  await first.getByRole('button',{name:'Download full pinned payable evidence'}).click();
  const exported=await page.evaluate(async()=>JSON.parse(await window.exportedEvidence.text()));
  assert.equal(exported.retainedPrivateEvidence.sentinel,'FULL-EVIDENCE-RETAINED');
  assert.equal(exported.retainedPrivateEvidence.nested.length,100);
  await first.locator('summary').first().click();
  await page.waitForFunction(()=>document.querySelector('.crm-history li').querySelectorAll('.receipt-line').length===0);
  await first.locator('summary').first().click();
  await first.locator('.receipt-line').first().waitFor();
  assert.equal(await first.getByRole('button',{name:'Download full pinned payable evidence'}).count(),0,'Reopened history starts with nested evidence collapsed');
  await page.getByText('Last independently accepted payable evidence',{exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.receipt-line').length===300);
  assert.deepEqual(errors,[]);
  console.log('Passed: 250 retained versions; lazy opening, closing and reopening; isolated siblings; accepted evidence; complete private export payload; no browser errors.');
}finally{
  await browser?.close();
}
