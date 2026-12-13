import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const root=fileURLToPath(new URL('../../../../',import.meta.url));
const sourceLines=[{key:'A',description:'Previously installed roof',acceptedCents:'9007199254740993'},{key:'B',description:'Flashing',acceptedCents:'4'}];
const targetLines=[{key:'X',description:'West wing',scheduledCents:'9007199254740990'},{key:'Y',description:'East wing',scheduledCents:'8'}];
const schedule={sha256:'a'.repeat(64),revision:6,lines:targetLines},progress={sha256:'b'.repeat(64)},writer={subject:'writer',tenantId:'tenant',entityId:'entity',branchIds:['branch'],grants:['read','write','submit','review'].map(v=>'commercial-schedules:'+v)};
const entry=`import React from 'react';import {createRoot} from 'react-dom/client';import UI from './src/CommercialProgressReconciliation.jsx';import {WorkspaceApi} from './src/lib/workspace-api.mjs';const api=new WorkspaceApi(),root=createRoot(document.getElementById('root'));window.mount=ctx=>root.render(React.createElement(UI,{key:ctx.subject,ctx,api,record:{id:'contract'},schedule:${JSON.stringify(schedule)},progress:${JSON.stringify(progress)},onAccepted:()=>window.accepted=true}));window.mount(${JSON.stringify(writer)});`;
const bundle=await build({stdin:{contents:entry,resolveDir:root},platform:'browser',bundle:true,write:false,define:{'process.env.NODE_ENV':'"production"'}});
const browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
try{
  const page=await browser.newPage();page.setDefaultTimeout(6000);
  const url='/v1/contracts/contract/commercial-reconciliation',events=[],receipts=new Map(),errors=[],used=[];
  let current=writer,accepted=null,drop=true,reject=false,revoke=false;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname,latest=events.at(-1)??null,basisSha256=(accepted?'d':'c').repeat(64);
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<div id="root"></div><script src="/test.js"></script>'});
    if(path==='/test.js')return route.fulfill({contentType:'text/javascript',body:bundle.outputFiles[0].text});
    if(path==='/auth/session')return route.fulfill({json:{context:current,csrfToken:'token'}});
    if(revoke)return route.fulfill({status:403,json:{error:'FORBIDDEN'}});
    if(path===url+'/history')return route.fulfill({json:{items:[...events].reverse(),nextBeforeRevision:null}});
    assert.equal(path,url);
    if(req.method()==='GET')return route.fulfill({json:{contractId:'contract',basisSha256,revision:events.length,latest,effective:accepted,sourceScheduleRevision:3,targetScheduleRevision:6,
      priorProgressSha256:progress.sha256,targetScheduleSha256:schedule.sha256,sourceLines,targetLines,needed:!accepted,blockedReason:null,financialEffect:'none',
      canPrepare:!accepted&&latest?.action!=='submit',canSubmit:!accepted&&latest?.action==='prepare',canReview:latest?.action==='submit'&&latest.actor!==current.subject}});
    const key=req.headers()['idempotency-key'],data=req.postDataJSON();used.push(key);assert.equal(req.headers()['x-csrf-token'],'token');
    if(receipts.has(key)){assert.deepEqual(data,receipts.get(key).data);return route.fulfill({json:{event:receipts.get(key).event,replayed:true}});}
    if(reject){reject=false;return route.fulfill({status:409,json:{error:'REVISION_CONFLICT'}});}
    assert.equal(data.basisSha256,basisSha256);assert.equal(data.expectedRevision,events.length);assert.equal(data.expectedSha256,latest?.sha256??null);
    const mappings=data.mappings??latest.mappings,revision=events.length+1;
    const event={id:'event'+revision,sha256:String(revision).padStart(64,'0'),revision,action:data.action,state:({prepare:'draft',submit:'in_review',accept:'accepted',return:'returned'})[data.action],
      sourceScheduleRevision:3,targetScheduleRevision:6,basisSha256,sourceLines,targetLines,totalCents:'9007199254740997',mappings,actor:current.subject,
      preparedBy:data.action==='prepare'?current.subject:latest.preparedBy,notes:data.notes};
    events.push(event);receipts.set(key,{event,data});if(data.action==='accept')accepted=event;
    if(drop){drop=false;return route.fulfill({status:503,json:{error:'RESPONSE_LOST'}});}
    return route.fulfill({json:{event,replayed:false}});
  });
  await page.goto('http://127.0.0.1:8849/');
  const p=page.getByRole('region',{name:'Reconcile previously accepted work'}),btn=name=>p.getByRole('button',{name,exact:true});
  async function choose(key,index,to,amount){
    await p.getByLabel('Destination for '+key+' allocation '+index).selectOption(to);
    await p.getByLabel('Amount for '+key+' allocation '+index+' (USD)',{exact:true}).fill(amount);
  }
  async function actor(subject){current={...writer,subject};await page.evaluate(c=>window.mount(c),current);await btn('Open reconciliation').click();}
  await btn('Open reconciliation').click();
  await choose('A',1,'X','90071992547409.89');await btn('Add destination for A').click();await choose('A',2,'Y','0.04');await choose('B',1,'Y','0.04');
  await p.getByLabel('Preparation notes').fill('Allocate installed work by wing.');
  await p.getByLabel('Amount for A allocation 2 (USD)').fill('0.05');
  await p.getByText('Allocations exceed the revised value for Y.').waitFor();assert.ok(await btn('Save reconciliation draft').isDisabled());
  await choose('A',2,'X','0.04');assert.ok(await btn('Save reconciliation draft').isDisabled());
  await choose('A',2,'Y','0.03');await p.getByText('Assign exactly $90071992547409.93 from A.').waitFor();
  await choose('A',2,'Y','0.04');await btn('Save reconciliation draft').click();await btn('Retry reconciliation save').click();
  await p.getByLabel('Submission notes').fill('Source allocations checked.');assert.equal(used[0],used[1]);assert.equal(events.length,1);
  await p.getByLabel('Amount for B allocation 1 (USD)').fill('0.03');assert.ok(await btn('Submit reconciliation for review').isDisabled());
  await p.getByLabel('Amount for B allocation 1 (USD)').fill('0.04');await btn('Submit reconciliation for review').click();
  await p.getByText('A separate reviewer can accept or return this reconciliation.').waitFor();
  await actor('reviewer');await p.getByLabel('Review decision').selectOption('return');await p.getByLabel('Review notes').fill('Clarify source A');await btn('Save reconciliation decision').click();
  await p.getByRole('status').filter({hasText:'Returned for correction.'}).waitFor();
  await actor('writer');assert.equal(await p.getByLabel('Amount for A allocation 2 (USD)').inputValue(),'0.04');
  await p.getByLabel('Preparation notes').fill('Clarified work in both wings');reject=true;await btn('Save reconciliation draft').click();await p.getByRole('alert').waitFor();
  assert.equal(await btn('Save reconciliation draft').count(),0);await btn('Refresh reconciliation').click();
  await p.getByLabel('Preparation notes').fill('Confirmed work in both wings');await btn('Save reconciliation draft').click();await p.getByLabel('Submission notes').fill('Checked again.');await btn('Submit reconciliation for review').click();
  await p.getByText('A separate reviewer can accept or return this reconciliation.').waitFor();await actor('reviewer');
  await p.getByLabel('Review decision').selectOption('accept');await p.getByLabel('Review notes').fill('Checked exact transfer and capacities');await btn('Save reconciliation decision').click();await page.waitForFunction(()=>window.accepted===true);
  await btn('View reconciliation history').click();await p.getByText('Revision 3 · Returned for correction').click();
  await p.getByText('Clarify source A',{exact:true}).waitFor();
  revoke=true;await btn('Refresh reconciliation').click();await p.getByRole('alert').waitFor();assert.equal(await p.getByRole('table').count(),0);
  assert.deepEqual(errors,[]);console.log('Reconciliation browser passed split and merged allocations, 18-digit precision, source and destination limits, retained key recovery, stale and revoked access, return, independent acceptance and history.');
}catch(error){for(const context of browser.contexts())for(const page of context.pages())console.error((await page.locator('body').innerText()).slice(0,1900));throw error;}finally{await browser.close();}
