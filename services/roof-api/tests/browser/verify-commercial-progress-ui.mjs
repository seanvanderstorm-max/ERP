import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const root=fileURLToPath(new URL('../../../../',import.meta.url));
const code='ROOF',record={id:'contract-1'},schedule={sha256:'1'.repeat(64),revision:3,throughDate:'2026-10-01',lines:[{key:code,description:'Roof installation',scheduledCents:'9007199254740999'}]};
const roles=['read','write','submit','review'].map(v=>'commercial-schedules:'+v);
const storedScenario=process.argv.includes('--stored');
const ctx={subject:'test-writer',tenantId:'tenant',entityId:'entity',branchIds:['branch'],grants:roles};
const entry=`import React from 'react';import {createRoot} from 'react-dom/client';import Panel from './src/CommercialProgressApplications.jsx';import {WorkspaceApi} from './src/lib/workspace-api.mjs';
const root=createRoot(document.getElementById('root')),api=new WorkspaceApi();window.mount=ctx=>root.render(React.createElement(Panel,{key:ctx.subject,api,ctx,record:${JSON.stringify(record)},schedule:${JSON.stringify(schedule)}}));window.mount(${JSON.stringify(ctx)});`;
const bundle=await build({stdin:{contents:entry,resolveDir:root},platform:'browser',bundle:true,write:false,define:{'process.env.NODE_ENV':'"production"'}});
const browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
try{
  const page=await browser.newPage();page.setDefaultTimeout(5000);
  const errors=[],events=[],receipts=new Map(),keys=[];
  let actor=ctx,drop=true,effective=null,conflict=false,block=null;
  page.on('pageerror',e=>errors.push(e.message));
  const url='/v1/contracts/'+record.id+'/commercial-progress',basisSha256='2'.repeat(64);
  await page.route('**/*',async route=>{
    const req=route.request(),path=new URL(req.url()).pathname,latest=events.at(-1)??null;
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<div id="root"></div><script src="/ui.js"></script>'});
    if(path==='/ui.js')return route.fulfill({contentType:'text/javascript',body:bundle.outputFiles[0].text});
    if(path==='/auth/session')return route.fulfill({json:{csrfToken:'token',context:actor}});
    if(path===url+'/history')return route.fulfill({json:{items:[...events].reverse(),nextBeforeRevision:null}});
    assert.equal(path,url);
    const previousCents=effective?.totals.toDateCents??'0',scheduledCents=schedule.lines[0].scheduledCents;
    const remainingCents=String(BigInt(scheduledCents)-BigInt(previousCents));
    if(req.method()==='GET')return route.fulfill({json:{basisSha256,contractId:record.id,scheduleSha256:schedule.sha256,scheduleRevision:3,
      revision:events.length,latest,effective,lines:block?[]:[{...schedule.lines[0],previousCents,remainingCents,
        ...(storedScenario?{previousStoredCents:effective?.totals.storedCents??'0',previousInstalledCents:effective?.totals.installedCents??'0'}:{})}],
      blockedReason:block,canPrepare:latest?.state!=='in_review'&&!block,canSubmit:latest?.state==='draft'&&!block,canReview:latest?.state==='in_review'&&latest.preparedBy!==actor.subject&&!block,financialEffect:'none'}});
    const key=req.headers()['idempotency-key'],data=req.postDataJSON();keys.push(key);
    assert.equal(req.headers()['x-csrf-token'],'token');
    if(receipts.has(key)){const saved=receipts.get(key);assert.deepEqual(saved.data,data);return route.fulfill({json:{event:saved.event,replayed:true}});}
    if(conflict){conflict=false;return route.fulfill({status:409,json:{error:'REVISION_CONFLICT'}});}
    assert.equal(data.expectedRevision,events.length);assert.equal(data.basisSha256,basisSha256);assert.equal(data.expectedSha256,latest?.sha256??null);
    const input=data.lines?.[0]??latest.lines[0],previousStoredCents=effective?.totals.storedCents??'0';
    const previousInstalledCents=String(BigInt(previousCents)-BigInt(previousStoredCents)),newWorkCents=input.newWorkCents??input.currentCents;
    const newStoredCents=input.newStoredCents??'0',storedInstalledCents=input.storedInstalledCents??'0';
    const currentCents=String(BigInt(newWorkCents)+BigInt(newStoredCents));
    const toDateCents=String(BigInt(currentCents)+BigInt(previousCents)),left=String(BigInt(scheduledCents)-BigInt(toDateCents));
    const totals={scheduledCents,previousCents,currentCents,toDateCents,remainingCents:left,...(storedScenario?{
      previousStoredCents,previousInstalledCents,newWorkCents,newStoredCents,storedInstalledCents,
      storedCents:String(BigInt(previousStoredCents)+BigInt(newStoredCents)-BigInt(storedInstalledCents)),
      installedCents:String(BigInt(previousInstalledCents)+BigInt(newWorkCents)+BigInt(storedInstalledCents))}:{})};
    const revision=events.length+1,event={...data,id:'e'+revision,revision,sha256:String(revision).repeat(64),scheduleSha256:schedule.sha256,scheduleRevision:3,
      state:({prepare:'draft',submit:'in_review',accept:'accepted',return:'returned'})[data.action],actor:actor.subject,preparedBy:data.action==='prepare'?actor.subject:latest.preparedBy,
      throughDate:data.throughDate??latest.throughDate,applicationNumber:(effective?.applicationNumber??0)+1,totals,lines:[{...schedule.lines[0],...totals,
        storageEvidence:input.storageEvidence??null,installationReference:input.installationReference??null}]};
    events.push(event);receipts.set(key,{data,event});if(data.action==='accept')effective=event;
    if(drop){drop=false;return route.fulfill({status:503,json:{error:'RESPONSE_LOST'}});}
    return route.fulfill({json:{event,replayed:false}});
  });
  await page.goto('http://127.0.0.1:8847/');
  const panel=page.getByRole('region',{name:'Commercial progress applications'}),btn=name=>panel.getByRole('button',{name,exact:true});
  const open=()=>btn('Open progress applications').click(),amount=panel.getByLabel('Current work for ROOF (USD)'),date=panel.getByLabel('Application through date');
  if(storedScenario){
    drop=false;
    const store=panel.getByLabel('New stored materials for ROOF (USD)'),transfer=panel.getByLabel('Installed from storage for ROOF (USD)');
    const switchTo=async subject=>{actor={...ctx,subject};await page.evaluate(c=>window.mount(c),actor);await open();};
    const accept=async()=>{
      const number=(effective?.applicationNumber??0)+1;
      await btn('Save application draft').click();await panel.getByLabel('Submission notes').fill('Inspected this period.');
      await btn('Submit application for review').click();await panel.getByText('A different reviewer can accept or return this application.').waitFor();
      await switchTo('test-independent');await panel.getByLabel('Review decision').selectOption('accept');await panel.getByLabel('Review notes').fill('Checked material movement.');
      await btn('Save application decision').click();await panel.getByText('Last accepted progress · Application '+number,{exact:true}).waitFor();
    };
    await open();await date.fill('2026-11-07');await store.fill('90071992547409.99');await panel.getByLabel('Preparation notes').fill('Material stored for this job.');
    assert.equal(await btn('Save application draft').isDisabled(),true);
    await panel.getByLabel('Material evidence for ROOF').fill('Delivery 14');await panel.getByLabel('Storage location for ROOF').fill('Job trailer');
    await transfer.fill('0.01');await panel.getByText('Installation exceeds previously accepted storage for ROOF.').waitFor();await transfer.fill('0');
    await accept();assert.equal(effective.totals.storedCents,schedule.lines[0].scheduledCents);
    await switchTo(ctx.subject);await date.fill('2026-11-08');await transfer.fill('300');await amount.fill('299.99');
    await panel.getByText('Include the materials installed from storage in current work for ROOF.').waitFor();
    await amount.fill('300');await panel.getByLabel('Preparation notes').fill('Installed stored material.');
    assert.equal(await btn('Save application draft').isDisabled(),true);
    await panel.getByLabel('Installation reference for ROOF').fill('Crew log 8');
    await panel.getByText('Total newly applied this period $0.00',{exact:true}).waitFor();
    const track=panel.getByLabel('Track retainage on this application');
    await track.check();
    await panel.getByLabel('Installed work retainage (%)',{exact:true}).fill('10');
    const storedRate=panel.getByLabel('Stored materials retainage (%)',{exact:true});
    await storedRate.fill('5');
    const confirmOpening=panel.getByLabel('Apply these rates to previously accepted amounts');
    await panel.getByText('The increase in retainage exceeds the value newly applied this period.').waitFor();
    assert.equal(await btn('Save application draft').isDisabled(),true);
    await confirmOpening.check();
    assert.equal(await btn('Save application draft').isEnabled(),true);
    await storedRate.fill('6');
    assert.equal(await confirmOpening.isChecked(),false);
    assert.equal(await btn('Save application draft').isDisabled(),true);
    await track.uncheck();
    await accept();assert.equal(effective.totals.currentCents,'0');assert.equal(effective.totals.newWorkCents,'0');assert.equal(effective.totals.installedCents,'30000');
    assert.equal(effective.totals.storedCents,String(BigInt(schedule.lines[0].scheduledCents)-30000n));assert.equal(effective.totals.toDateCents,schedule.lines[0].scheduledCents);
    await panel.getByText('Installation reference · Crew log 8',{exact:true}).waitFor();
    await btn('View application history').click();await panel.getByText('Revision 1 · Draft saved').click();
    await panel.locator('details[open]').getByText('Material evidence · Delivery 14 · Storage location · Job trailer',{exact:true}).waitFor();
    assert.deepEqual(errors,[]);console.log('Stored-material UI passed evidence, accepted opening storage, exact-cent capacity, total-installed minus prior storage, zero-new-value transfer at full schedule capacity, separate review and retained history.');
  }else{
  await open();await date.fill('2026-11-07');await amount.fill('90071992547410.00');await panel.getByLabel('Preparation notes').fill('Installed field shingles');
  await panel.getByText('Current work exceeds the amount remaining for ROOF.').waitFor();
  assert.equal(await btn('Save application draft').isDisabled(),true);
  await amount.fill('90071992547409.97');await btn('Save application draft').click();await btn('Retry application save').click();await panel.getByText('Latest progress · Application 1').waitFor();
  assert.equal(events.length,1);assert.equal(keys[0],keys[1]);await amount.fill('90071992547409.98');await panel.getByLabel('Submission notes').fill('Checked installed work');
  assert.equal(await btn('Submit application for review').isDisabled(),true);
  await amount.fill('90071992547409.97');await btn('Submit application for review').click();await panel.getByText('A different reviewer can accept or return this application.').waitFor();
  actor={...ctx,subject:'test-independent'};await page.evaluate(c=>window.mount(c),actor);await open();
  await panel.getByLabel('Review decision').selectOption('return');await panel.getByLabel('Review notes').fill('Clarify quantity');await btn('Save application decision').click();
  await panel.getByText('Clarify quantity',{exact:true}).waitFor();assert.equal(await amount.inputValue(),'90071992547409.97');
  actor=ctx;await page.evaluate(c=>window.mount(c),actor);await open();
  await panel.getByLabel('Preparation notes').fill('Added crew report');await btn('Save application draft').click();await panel.getByLabel('Submission notes').fill('Confirmed');await btn('Submit application for review').click();
  await panel.getByText('A different reviewer can accept or return this application.').waitFor();
  actor={...ctx,subject:'test-independent'};await page.evaluate(c=>window.mount(c),actor);await open();
  await panel.getByLabel('Review decision').selectOption('accept');await panel.getByLabel('Review notes').fill('Verified revised work');await btn('Save application decision').click();
  await panel.getByText('Last accepted progress · Application 1').waitFor();assert.equal(await amount.inputValue(),'0.00');
  await date.fill('2026-11-07');await amount.fill('0.02');await panel.getByText('Choose a date on or after the schedule date',{exact:false}).waitFor();
  await date.fill('2026-11-14');await panel.getByText('To date $90071992547409.99 · Remaining after this period $0.00').waitFor();
  await panel.getByLabel('Preparation notes').fill('Final two cents');conflict=true;await btn('Save application draft').click();await btn('Refresh applications').waitFor();
  await panel.getByRole('alert').waitFor();assert.equal(await amount.count(),0);
  block='Accepted schedule changed. Review prior progress before continuing.';await btn('Refresh applications').click();await panel.getByText(block).waitFor();assert.equal(await amount.count(),0);
  await btn('View application history').click();await panel.getByText('Revision 3 · Returned for correction').waitFor();
  assert.deepEqual(errors,[]);console.log('Progress application UI passed exact cent capacity, return and revision, same-key recovery, independent review, accepted balance, dates, stale conflict, blocked revised schedule and retained history.');
  }
}finally{await browser.close();}
