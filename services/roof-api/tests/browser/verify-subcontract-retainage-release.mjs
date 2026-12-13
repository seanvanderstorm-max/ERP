import assert from 'node:assert/strict';
import path from 'node:path';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {disbursementFixture} from '../../dist/tests/helpers/disbursement-fixture.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {receiptScanner} from '../../dist/tests/helpers/material-receipt-fixture.js';
import {createApp} from '../../dist/src/http/app.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {provisionMembership,operatingGrants} from '../../dist/scripts/provision-identity.js';

if (process.env.ROOF_BROWSER_SYNTHETIC !== 'roof_p7av_synthetic') throw Error('Explicit synthetic release browser opt-in required');
process.env.ROOF_SHADOW_POSTING = 'synthetic_only';
const {chromium} = await import(process.env.ROOF_PLAYWRIGHT ?? 'playwright');
const db = await setupDatabase(), issuer = await testIssuer(), origin = 'http://127.0.0.1:8846';
let app,browser;
try {
  const f = await disbursementFixture(db,true,{rateBps:1100,agreementReference:'SC-104'});
  const policy = await f.policy(), evidence = f.documents[0];
  for (const subject of ['test-user-a','test-reviewer']) {
    await provisionMembership(db.owner,{issuer:issuer.url,subject,tenantId:f.writer.tenantId,entityId:f.writer.entityId,
      branchIds:f.writer.branchIds,grants:[...operatingGrants],operator:'subcontract-release-browser',reason:'Synthetic independent release review'});
  }
  const identity = await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,
    ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
  app = createApp({pool:db.pool,documents:{scanner:receiptScanner},identity});
  await registerWeb(app,path.resolve('../../dist'));
  await app.listen({host:'127.0.0.1',port:8846});
  browser = await chromium.launch({executablePath:process.env.ROOF_CHROME ?? process.env.ROOF_CHROME,headless:true});
  const errors = [];
  async function signIn(subject) {
    issuer.control.subject = subject;
    const page = await browser.newPage({viewport:{width:1440,height:960}});
    page.setDefaultTimeout(12000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(origin+'/workspace');
    await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
    await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Supplier payments',exact:true}).click();
    return page;
  }
  const preparer = await signIn('test-user-a');
  await preparer.getByRole('tab',{name:'Retainage releases',exact:true}).click();
  await preparer.getByRole('button',{name:'New retainage release',exact:true}).click();
  await preparer.getByLabel('Release title',{exact:true}).fill('Release accepted subcontract work');
  await preparer.getByLabel('Accepted supplier payment policy',{exact:true}).selectOption(policy.versionId);
  await preparer.getByLabel('Subcontractor',{exact:true}).selectOption(f.vendor.id);
  await preparer.getByLabel('Subcontract bill',{exact:true}).selectOption(f.billPin.billVersionId);
  await preparer.getByLabel('Release date',{exact:true}).fill(f.day);
  await preparer.getByLabel('Authorization reference',{exact:true}).fill('SC-AUTH-01');
  await preparer.getByLabel('Release amount (USD)',{exact:true}).fill('2.00');
  await preparer.getByLabel('Authorization reason',{exact:true}).fill('Approved installed subcontract work under the signed agreement.');
  await preparer.getByLabel('Payment evidence job',{exact:true}).selectOption(evidence.jobId);
  await preparer.getByRole('button',{name:'Add payment private evidence',exact:true}).click();
  await preparer.getByLabel('Payment document 1',{exact:true}).selectOption(evidence.versionId);
  await preparer.getByRole('button',{name:'Save release draft',exact:true}).click();
  await preparer.getByLabel('Release review reason',{exact:true}).fill('Matched the amount to written authorization.');
  await preparer.getByRole('button',{name:'Submit retainage release',exact:true}).click();
  await preparer.getByText('in review · v2',{exact:true}).waitFor();
  const reviewer = await signIn('test-reviewer');
  await reviewer.getByRole('tab',{name:'Retainage releases',exact:true}).click();
  await reviewer.getByRole('button',{name:'Open retainage release',exact:true}).click();
  await reviewer.getByLabel('Release review reason',{exact:true}).fill('Independently verified the contract condition and amount.');
  await reviewer.getByLabel('Acknowledge exact retainage release',{exact:true}).check();
  await reviewer.getByRole('button',{name:'Accept retainage release',exact:true}).click();
  await reviewer.getByText('accepted · v3',{exact:true}).waitFor();
  await reviewer.reload();
  await reviewer.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Supplier payments',exact:true}).click();
  await reviewer.getByRole('heading',{name:'Bill capacity'}).waitFor();
  for (const [label,amount] of [['Approved releases','$2.00'],['Outstanding subcontract retainage','$3.45'],['Payable after releases','$51.05']]) {
    await reviewer.getByText(label,{exact:true}).first().locator('..').getByText(amount,{exact:true}).waitFor();
  }
  const response = await reviewer.request.get(origin+'/v1/supplier-payments/report');
  assert.equal(response.status(),200);
  const row = (await response.json()).bills.find(row=>row.id===f.bill.id);
  assert.equal(row.remainingPreparationCents,'5105');
  assert.equal(row.outstandingRetainageCents,'345');
  assert.deepEqual(errors,[]);
  console.log('Signed-in Chromium prepared, independently approved and reloaded the subcontractor retainage release.');
} finally {
  await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();
}
