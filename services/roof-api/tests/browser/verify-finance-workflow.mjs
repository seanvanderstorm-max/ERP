import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import path from 'node:path';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {cashFixture} from '../../dist/tests/helpers/cash-fixture.js';
import {tenantAWriter,branchAId,branchA2Id} from '../../dist/tests/helpers/principals.js';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {provisionMembership,operatingGrants,optionalOperatingGrants} from '../../dist/scripts/provision-identity.js';
import {post as createBudget} from './operating-budgets-driver.mjs';
import {post as createComparison} from './comparative-statements-driver.mjs';
import {post as createStatement} from './management-statements-driver.mjs';

if (process.env.ROOF_BROWSER_SYNTHETIC !== 'roof_phase2a_synthetic')
  throw Error('Use the isolated RoofUs synthetic browser database for this test.');
process.env.ROOF_AR_SHADOW_POSTING='synthetic_only';
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT ?? 'playwright');
const db=await setupDatabase();
let issuer, app, reservation, browser;
try {
  issuer=await testIssuer();
  reservation=createServer();
  await new Promise((resolve,reject)=>reservation.once('error',reject).listen(0,'127.0.0.1',resolve));
  const port=reservation.address().port, origin='http://127.0.0.1:'+port;
  const identity=await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,
    ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
  app=createApp({pool:db.pool,identity});await registerWeb(app,path.resolve(process.env.ROOF_TEST_WEB_DIST ?? '../../dist'));
  await new Promise(resolve=>reservation.close(resolve));
  await app.listen({host:'127.0.0.1',port});
  const subject='finance-workflow-review';
  await provisionMembership(db.owner,{issuer:issuer.url,subject,tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,
    branchIds:[branchAId,branchA2Id],grants:[...operatingGrants,...optionalOperatingGrants],operator:subject,reason:'Isolated finance workflow regression'});
  issuer.control.subject=subject;
  browser=await chromium.launch({executablePath:process.env.ROOF_CHROME ?? process.env.ROOF_CHROME,headless:true});
  const context=await browser.newContext({timezoneId:'America/Chicago'}),page=await context.newPage(),session={page,origin};
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(18000);
  await page.goto(origin+'/workspace');
  await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
  const nav=page.getByRole('navigation',{name:'Main navigation'});
  await nav.waitFor();
  await page.clock.setFixedTime(new Date('2026-04-01T01:30:00Z')); // March 31, 8:30 p.m. in Texas.
  const open=name=>nav.getByRole('button',{name,exact:true}).click();
  const button=name=>page.getByRole('button',{name,exact:true}).click();
  async function isLocalDay(label) {
    const input=page.getByLabel(label,{exact:true});
    await input.waitFor();
    assert.equal(await input.inputValue(),'2026-03-31',label);
  }
  await open('Customer billing');
  await button('New customer invoices');
  await isLocalDay('Billing document date'); await isLocalDay('Billing accounting date');
  await open('Cash forecast');
  await page.getByRole('tab',{name:'Payments received'}).click();
  await button('Record payment received'); await isLocalDay('Receipt date');
  await page.getByRole('tab',{name:'Job budget vs. actuals'}).click();
  await isLocalDay('Job reporting cutoff');
  await page.getByRole('tab',{name:'Payments received'}).click(); await isLocalDay('Receipt date');
  await open('Supplier payments');
  await button('New payment evidence'); await isLocalDay('Payment date');
  await open('Financial foundation');
  await page.getByText('To start directly in RoofUs, open Cash forecast or Group reporting.',{exact:false}).waitFor();
  const reason='Check the reporting workbook search for the isolated Texas pilot.';
  const cases=[
    {pageName:'Operating budgets',noun:'budget',label:'Budget workbooks',base:'/v1/operating-budgets',title:'Synthetic March roofing budget',
      create:title=>createBudget(session,'create_budget',{title,startMonth:'2026-03',reason}),period:'2026-03-01 to 2027-02-28'},
    {pageName:'Comparative statements',noun:'comparison',label:'Comparison workbooks',base:'/v1/comparative-statements',title:'Synthetic March comparative results',
      create:title=>createComparison(session,'create_comparison',{title,currentMonth:'2026-03',reason}),period:'2026-02-01 to 2026-03-31'},
    {pageName:'Management statements',noun:'statement',label:'Management workbooks',base:'/v1/management-statements',title:'Synthetic March management results',
      create:title=>createStatement(session,'open_management_month',{title,month:'2026-03',reason}),period:'2026-03-01 to 2026-03-31'}
  ];
  for (const item of cases) {
    const event=await item.create(item.title);
    await open(item.pageName);
    const search=page.getByLabel('Find a '+item.noun,{exact:true});
    async function find(query) {
      await search.fill(query);
      const [response]=await Promise.all([
        page.waitForResponse(r=>{const u=new URL(r.url());return u.pathname===item.base && u.searchParams.get('search')===query;}),
        search.press('Enter')
      ]);
      assert.equal(response.status(),200);
    }
    await find(item.title);
    const options=page.getByLabel(item.label,{exact:true});
    await options.locator('option',{hasText:item.title}).waitFor({state:'attached'});
    assert.ok((await options.locator('option',{hasText:item.title}).textContent()).includes(item.period));
    await options.selectOption(event.workbookId);
    await page.getByRole('heading',{name:item.title,exact:true}).waitFor();
    await find('Unmatched synthetic workbook');
    await page.getByText(/No .*match this name/).waitFor();
    assert.equal(await options.inputValue(),event.workbookId);
  }
  const fixture=await cashFixture(db);
  const second=await fixture.createBilling('invoice',{
    ...fixture.invoiceData(fixture.basis,'FLOW-UNPOSTED','1000','80'), title:'Accepted invoice awaiting AR'
  },'flow-unposted-create');
  await fixture.acceptBilling(second.result.record.id,1,'flow-unposted');
  async function openInvoice(title) {
    await open('Customer billing');
    const item=page.locator('article').filter({has:page.getByText(title,{exact:true})});
    await item.getByRole('button',{name:'Open billing record',exact:true}).click();
    await page.getByRole('heading',{name:title,exact:true}).waitFor();
  }
  await openInvoice('Accepted invoice awaiting AR');
  await page.getByText('Review and post this invoice edition in the customer AR ledger before preparing a payment application.').waitFor();
  assert.equal(await page.getByRole('button',{name:'Prepare invoice application'}).count(),0);
  await button('Back to customer billing');
  await openInvoice(fixture.invoice.data.title);
  const records=async()=>(await (await page.request.get(origin+'/v1/cash-preparation')).json()).records;
  const before=await records();
  await button('Prepare invoice application');
  const form=page.locator('form').filter({has:page.getByLabel('Receipt or application customer')});
  await form.waitFor();
  assert.equal(await page.getByRole('tab',{name:'Payments received'}).getAttribute('aria-selected'),'true');
  assert.equal(await form.getByLabel('Receipt or application customer').inputValue(),fixture.job.customerId);
  assert.equal(await form.getByLabel('Application invoice 1',{exact:true}).isChecked(),true);
  assert.equal(await form.getByLabel('Proposed invoice USD 1',{exact:true}).inputValue(),'');
  assert.equal(await form.getByLabel('Exact application funding').inputValue(),'');
  assert.equal(await form.getByLabel('Accepted cash policy').inputValue(),'');
  await form.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.deepEqual(await records(),before);
  await openInvoice(fixture.invoice.data.title);
  await page.route('**/v1/cash-preparation/sources',async route=>{
    const response=await route.fetch(),sources=await response.json();
    await route.fulfill({response,json:{...sources,billing:[]}});
  },{times:1});
  await button('Prepare invoice application');
  await page.getByText('This invoice edition is no longer available for an application. Review its posting and remaining amount.').waitFor();
  assert.equal(await page.getByLabel('Exact application funding').count(),0);
  assert.deepEqual(await records(),before);
  await provisionMembership(db.owner,{issuer:issuer.url,subject:'finance-read-only-cash',tenantId:tenantAWriter.tenantId,
    entityId:tenantAWriter.entityId,branchIds:[branchAId,branchA2Id],
    grants:[...operatingGrants,...optionalOperatingGrants].filter(g=>g!=='cash:write'),operator:subject,reason:'Verify finance handoff permission'});
  issuer.control.subject='finance-read-only-cash';
  const reader=await browser.newContext({timezoneId:'America/Chicago'}),readPage=await reader.newPage();
  await readPage.goto(origin+'/workspace');await readPage.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
  await readPage.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Customer billing',exact:true}).click();
  await readPage.locator('article').filter({has:readPage.getByText(fixture.invoice.data.title,{exact:true})})
    .getByRole('button',{name:'Open billing record',exact:true}).click();
  await readPage.getByRole('heading',{name:fixture.invoice.data.title,exact:true}).waitFor();
  assert.equal(await readPage.getByRole('button',{name:'Prepare invoice application'}).count(),0);
  assert.deepEqual(errors,[]);
  assert.ok(issuer.control.pkceChecked);
  console.log('Finance workflow passed: Texas month-end invoice, receipt, supplier payment and job cutoff; retained payment tab; three reporting selectors; unposted invoice excluded; posted invoice opened a matching cash application with no funds selected, no implied amount and no record created.');
} finally {
  if(reservation?.listening)await new Promise(resolve=>reservation.close(resolve));
  await browser?.close();await app?.close();await issuer?.close();await db.close();
}
