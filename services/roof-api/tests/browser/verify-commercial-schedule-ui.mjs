import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const root=fileURLToPath(new URL('../../../../',import.meta.url));
const uuid=n=>'12345678-1111-4000-8000-'+String(n).padStart(12,'0');
const grants=['jobs:read','customers:read','contracts:read','deliveries:read','proposals:read','estimates:read','inspections:read','properties:read',...['read','write','submit','review'].map(a=>'commercial-schedules:'+a)];
const ctx={subject:uuid(1),tenantId:uuid(2),entityId:uuid(3),branchIds:[uuid(4)],grants};
const contract={id:uuid(7),revision:3,branchId:uuid(4),jobId:uuid(5),state:'converted'};
const basis={contractId:contract.id,contractVersionId:uuid(8),contractSnapshotSha256:'1'.repeat(64),jobId:contract.jobId,branchId:contract.branchId,netSalesCents:'9007199254740993',totalCents:'9307199254740993',currency:'USD'};
const entry=`import React from 'react';import {createRoot} from 'react-dom/client';import Panel from './src/CommercialScheduleWorkspace.jsx';import {WorkspaceApi} from './src/lib/workspace-api.mjs';
const root=createRoot(document.getElementById('root')),api=new WorkspaceApi();window.mount=ctx=>root.render(React.createElement(Panel,{api,ctx,record:${JSON.stringify(contract)}}));window.mount(${JSON.stringify(ctx)});`;
const bundle=await build({stdin:{contents:entry,resolveDir:root},platform:'browser',bundle:true,write:false,define:{'process.env.NODE_ENV':'"production"'}});
const browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
try {
 const page=await browser.newPage();page.setDefaultTimeout(5000);
 const errors=[],events=[],commands=new Map(),attempts=[];
 const basisSha256='2'.repeat(64),path='/v1/contracts/'+contract.id+'/commercial-schedule';
 let actor=ctx,drop=true,simulateConflict=false,effective=null,acceptanceBlockedReason=null;
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
   const req=route.request(),p=new URL(req.url()).pathname,latest=events.at(-1)??null;
   if(p==='/')return route.fulfill({contentType:'text/html',body:'<div id="root"></div><script src="/ui.js"></script>'});
   if(p==='/ui.js')return route.fulfill({contentType:'text/javascript',body:bundle.outputFiles[0].text});
   if(p==='/auth/session')return route.fulfill({json:{context:actor,csrfToken:'token-'+actor.subject}});
   if(p===path+'/history')return route.fulfill({json:{items:[...events].reverse(),nextBeforeRevision:null}});
   if(p!==path)return route.fulfill({status:404,body:''});
   if(req.method()==='GET')return route.fulfill({json:{basis,basisSha256,revision:events.length,latest,effective,acceptanceBlockedReason,
       canPrepare:latest?.state!=='in_review',canSubmit:latest?.state==='draft',canReview:latest?.state==='in_review'&&latest.preparedBy!==actor.subject,financialEffect:'none'}});
   const data=req.postDataJSON(),key=req.headers()['idempotency-key'];attempts.push(key);
   assert.equal(req.headers()['x-csrf-token'],'token-'+actor.subject);
   if(commands.has(key)){const saved=commands.get(key);assert.deepEqual(saved.data,data);return route.fulfill({json:{event:saved.event,replayed:true}});}
   if(simulateConflict){simulateConflict=false;return route.fulfill({status:409,json:{error:'REVISION_CONFLICT'}});}
   assert.equal(data.expectedRevision,events.length);assert.equal(data.expectedSha256,latest?.sha256??null);assert.equal(data.basisSha256,basisSha256);
   const revision=events.length+1;
   const event={...latest,...data,id:uuid(10+revision),sha256:String(revision).repeat(64),revision,actor:actor.subject,preparedBy:data.action==='prepare'?actor.subject:latest.preparedBy,
      scheduledTotalCents:basis.netSalesCents,createdAt:new Date().toISOString(),state:({prepare:'draft',submit:'in_review',accept:'accepted',return:'returned'})[data.action]};
   events.push(event);commands.set(key,{data,event});if(data.action==='accept')effective=event;
   if(drop){drop=false;return route.fulfill({status:503,json:{error:'RESPONSE_LOST'}});}
   return route.fulfill({json:{event,replayed:false}});
 });
 await page.goto('http://127.0.0.1:8847/');
 const panel=page.getByRole('region',{name:'Commercial schedule of values'});
 const button=name=>panel.getByRole('button',{name,exact:true});
 const open=()=>button('Open schedule of values').click();
 const changeActor=async who=>{actor=who;await page.evaluate(x=>window.mount(x),who);};
 await open();
 await panel.getByLabel('Contract amount basis').selectOption('net_sales');await panel.getByLabel('Schedule through date').fill('2026-11-30');
 await panel.getByLabel('Line code').fill('labor');await panel.getByLabel('Work description').fill('Roof labor');await panel.getByLabel('Scheduled amount (USD)').fill('90071992547409.91');
 await button('Add work item').click();await panel.getByLabel('Line code').nth(1).fill('LABOR');await panel.getByLabel('Work description').nth(1).fill('Flashing');await panel.getByLabel('Scheduled amount (USD)').nth(1).fill('0.01');
 await panel.getByText('Each line needs a unique code.').waitFor();
 await panel.getByLabel('Line code').nth(1).fill('flashing');await panel.getByText('$0.01 left to allocate').waitFor();
 await panel.getByLabel('Preparation notes').fill('Allocate contract amount');assert.equal(await button('Save schedule draft').isDisabled(),true);
 await panel.getByLabel('Scheduled amount (USD)').nth(1).fill('0.02');await button('Save schedule draft').click();
 await button('Retry the same save').click();await panel.getByRole('heading',{name:'Latest schedule · Revision 1'}).waitFor();assert.equal(attempts[0],attempts[1]);assert.equal(events.length,1);
 await panel.getByLabel('Work description').first().fill('EDIT');await panel.getByLabel('Submission notes').fill('Ready for review');assert.equal(await button('Submit for review').isDisabled(),true);
 await panel.getByLabel('Work description').first().fill('Roof labor');await button('Submit for review').click();
 await panel.getByText('An independent reviewer with commercial schedule review access can accept or return this schedule.').waitFor();
 await changeActor({...ctx,subject:uuid(90)});await open();await panel.getByLabel('Review decision').selectOption('accept');await panel.getByLabel('Review notes').fill('Totals verified');await button('Save review decision').click();
 await panel.getByRole('heading',{name:'Accepted schedule · Revision 3'}).waitFor();
 await panel.getByLabel('Preparation notes').fill('New version');simulateConflict=true;await button('Save schedule draft').click();await panel.getByText('The schedule or its source changed.',{exact:false}).waitFor();
 assert.equal(await button('Save schedule draft').count(),0);assert.equal(await panel.getByRole('heading',{name:'Accepted schedule · Revision 3'}).count(),0);await button('Refresh schedule').click();await panel.getByLabel('Preparation notes').fill('Proposed revision');await button('Save schedule draft').click();
 await panel.getByRole('heading',{name:'Latest schedule · Revision 4'}).waitFor();assert.equal(await panel.getByRole('heading',{name:'Accepted schedule · Revision 3'}).count(),1);
 await button('View schedule history').click();await panel.getByText('Revision 1 · Draft saved',{exact:true}).waitFor();
 await panel.getByLabel('Submission notes').fill('Review the revised schedule');await button('Submit for review').click();
 await panel.getByText('An independent reviewer with commercial schedule review access can accept or return this schedule.').waitFor();
 acceptanceBlockedReason='Record installation of remaining stored materials before accepting a revised schedule.';
 await changeActor(ctx);await open();await panel.getByText(acceptanceBlockedReason).waitFor();
 assert.equal(await panel.getByLabel('Review decision').locator('option[value="accept"]').evaluate(option=>option.disabled),true);
 await panel.getByLabel('Review decision').selectOption('return');await panel.getByLabel('Review notes').fill('Pending stored material balance');await button('Save review decision').click();
 await panel.getByRole('heading',{name:'Latest schedule · Revision 6'}).waitFor();
 assert.equal(await panel.getByRole('heading',{name:'Accepted schedule · Revision 3'}).count(),1);
 await changeActor({...ctx,grants:ctx.grants.filter(g=>g!=='commercial-schedules:read')});await page.getByText('Your account needs commercial schedule read access',{exact:false}).waitFor();
 assert.equal(await panel.count(),0);assert.deepEqual(errors,[]);
 console.log('Commercial schedule browser passed exact cents beyond Number range, duplicate codes, cent mismatch, same-key retry, unsaved edit protection, two-user review, accepted baseline, conflicts, history and revoked permissions.');
} finally {await browser.close();}
