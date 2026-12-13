import assert from 'node:assert/strict';
import path from 'node:path';
import {build} from 'esbuild';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {contractFixture, acceptance, newJob} from '../../dist/tests/helpers/contract-fixture.js';
import {contractCommand} from '../../dist/src/contracts/service.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {createApp} from '../../dist/src/http/app.js';
import {createIdentityService, identityEnvironment} from '../../dist/src/auth/identity.js';
import {provisionMembership, operatingGrants} from '../../dist/scripts/provision-identity.js';

if (process.env.ROOF_BROWSER_SYNTHETIC!=='roof_p7am_synthetic') throw Error('The marked commercial schedule test database is required.');
const root=path.resolve('../..'), origin='http://127.0.0.1:8845';
const bundle=await build({absWorkingDir:root,bundle:true,write:false,format:'esm',platform:'browser',jsx:'automatic',loader:{'.css':'empty'},
  stdin:{contents:"import React from 'react';import {createRoot} from 'react-dom/client';import Workspace from './src/ProtectedWorkspace.jsx';createRoot(document.getElementById('root')).render(<Workspace/>);",resolveDir:root,loader:'jsx'}});
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const db=await setupDatabase(), issuer=await testIssuer();
let app,browser;
try {
  const f=await contractFixture(db), contract=(await f.record()).result.record;
  await contractCommand(db.pool,f.reviewer,'accept',acceptance(contract),'browser-accept',contract.id,1,f.contractOptions);
  await contractCommand(db.pool,f.ctx,'convert',newJob('BROWSER-SCHEDULE'),'browser-convert',contract.id,2,f.contractOptions);
  const url='/v1/contracts/'+contract.id+'/commercial-schedule';
  const roles={'test-user-a':['read','write','submit'],'test-reviewer':['read','review'],'test-billing':[]};
  for(const [subject,rights] of Object.entries(roles)) {
    await provisionMembership(db.owner,{issuer:issuer.url,subject,tenantId:f.ctx.tenantId,entityId:f.ctx.entityId,branchIds:f.ctx.branchIds,
      grants:[...operatingGrants,...rights.map(right=>'commercial-schedules:'+right)],operator:'schedule-browser',reason:'Synthetic commercial schedule workflow'});
  }
  const identity=await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
  app=createApp({pool:db.pool,identity,deliveries:f.options,contracts:f.contractOptions});
  app.get('/workspace',async(_,reply)=>reply.type('text/html').send('<div id="root"></div><script type="module" src="/fixture.js"></script>'));
  app.get('/fixture.js',async(_,reply)=>reply.type('text/javascript').send(bundle.outputFiles[0].contents));
  await app.listen({host:'127.0.0.1',port:8845});
  browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
  const errors=[];
  async function signIn(subject) {
    issuer.control.subject=subject;
    const page=await browser.newPage();page.setDefaultTimeout(8000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(origin+'/workspace');
    await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
    await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Contracts',exact:true}).click();
    await page.getByRole('button',{name:'Open contract',exact:true}).click();
    await page.getByRole('heading',{name:contract.title,exact:true}).waitFor();
    return page;
  }
  async function open(page) {
    const panel=page.getByRole('region',{name:'Commercial schedule of values'});
    await panel.getByRole('button',{name:'Open schedule of values'}).click();
    return panel;
  }
  async function save(page,panel,name) {
    const [response]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===url&&r.request().method()==='POST'),panel.getByRole('button',{name,exact:true}).click()]);
    assert.ok(response.ok(),await response.text());
  }
  const preparer=await signIn('test-user-a'), draft=await open(preparer);
  await draft.getByLabel('Contract amount basis').selectOption('net_sales');
  await draft.getByLabel('Schedule through date').fill(process.argv.includes('--progress')?'2026-10-30':'2026-11-17');
  await draft.getByLabel('Line code').fill('ROOF');
  await draft.getByLabel('Work description').fill('Roof installation');
  const cents=BigInt(contract.handoff.contractPrice.netSalesCents);
  const money=v=>String(v/100n)+'.'+String(v%100n).padStart(2,'0');
  await draft.getByLabel('Scheduled amount (USD)').fill(money(cents-1n));
  await draft.getByLabel('Preparation notes').fill('Roof work and site cleanup.');
  assert.equal(await draft.getByRole('button',{name:'Save schedule draft'}).isEnabled(),false);
  await draft.getByRole('button',{name:'Add work item'}).click();
  await draft.getByLabel('Line code').nth(1).fill('CLEAN');
  await draft.getByLabel('Work description').nth(1).fill('Site cleanup');
  await draft.getByLabel('Scheduled amount (USD)').nth(1).fill('0.01');
  await save(preparer,draft,'Save schedule draft');
  await draft.getByLabel('Submission notes').fill('Checked both lines against the contract net price.');
  await save(preparer,draft,'Submit for review');
  const reviewer=await signIn('test-reviewer'), review=await open(reviewer);
  await review.getByLabel('Review decision').selectOption('accept');
  await review.getByLabel('Review notes').fill('Checked scope and exact contract total.');
  await save(reviewer,review,'Save review decision');
  await review.getByRole('button',{name:'View schedule history'}).click();
  await review.getByText(/^Revision 2 · /).click();
  await review.getByText('Checked both lines against the contract net price.',{exact:true}).first().waitFor();
  const result=await reviewer.request.get(origin+url),state=await result.json();
  assert.equal(state.revision,3);assert.equal(state.effective.scheduledTotalCents,String(cents));
  const ordinary=await signIn('test-billing');
  assert.equal((await ordinary.request.get(origin+url)).status(),403);
  assert.equal(await ordinary.getByRole('button',{name:'Open schedule of values'}).count(),0);
  if(process.argv.includes('--stored')){
    const {verifyStoredMaterials}=await import('./commercial-stored-materials-workflow.mjs');
    await verifyStoredMaterials({preparer,reviewer,ordinary,origin,contractId:contract.id});
  }
  if(process.argv.includes('--retainage-release')||process.argv.includes('--mid-job-release')){
    const {verifyRetainageRelease}=await import('./commercial-retainage-release-workflow.mjs');
    await verifyRetainageRelease({preparer,reviewer,ordinary,origin,contractId:contract.id,scheduledCents:cents,midJob:process.argv.includes('--mid-job-release')});
  }
  if(process.argv.includes('--progress')){
    const {verifyCommercialProgress}=await import('./commercial-progress-workflow.mjs');
    await verifyCommercialProgress({signIn,open,ordinary,origin,contractId:contract.id,scheduledCents:cents,preparer,scheduleReviewer:reviewer});
  }
  assert.deepEqual(errors,[]);
  console.log('Signed-in Chromium passed converted contract navigation, one-cent mismatch, two work items, submission, independent approval, history and billing-only isolation.');
} finally {await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();}
