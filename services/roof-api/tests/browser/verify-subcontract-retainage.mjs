import assert from 'node:assert/strict';
import path from 'node:path';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {payableFixture} from '../../dist/tests/helpers/payable-fixture.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {createApp} from '../../dist/src/http/app.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {provisionMembership,operatingGrants} from '../../dist/scripts/provision-identity.js';

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_p7au_synthetic') throw Error('Explicit synthetic subcontractor browser opt-in required');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const db=await setupDatabase(),issuer=await testIssuer(),origin='http://127.0.0.1:8846';
let app,browser;
try {
  const f=await payableFixture(db,false,'accrual',true), tax=await f.prepareTax();
  const bill=(await f.createPayable('bill',f.payableData(tax))).result.record;
  for(const subject of ['test-user-a','test-reviewer']){
    await provisionMembership(db.owner,{issuer:issuer.url,subject,tenantId:f.writer.tenantId,entityId:f.writer.entityId,
      branchIds:f.writer.branchIds,grants:[...operatingGrants],operator:'subcontract-retainage-browser',reason:'Synthetic bill retainage review'});
  }
  const identity=await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,
    ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
  app=createApp({pool:db.pool,identity});
  await registerWeb(app,path.resolve('../../dist'));
  await app.listen({host:'127.0.0.1',port:8846});
  browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
  const errors=[];
  async function openBill(subject){
    issuer.control.subject=subject;
    const page=await browser.newPage({viewport:{width:1440,height:960}});
    page.setDefaultTimeout(12000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(origin+'/workspace');
    await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
    await nav(page,'Bills & credits');
    await page.getByRole('tab',{name:'Vendor bills',exact:true}).click();
    await page.getByRole('button',{name:'Open payable record',exact:true}).click();
    return page;
  }
  function nav(page,name){return page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name,exact:true}).click();}
  async function balances(region){
    for(const [label,amount] of [['Gross subcontract bill','$54.50'],['Eligible subcontract work','$49.50'],['Subcontract retainage held','$5.45'],['Payable before applications','$49.05']]){
      const row=region.getByText(label,{exact:true}).locator('..');
      await row.getByText(amount,{exact:true}).waitFor();
    }
  }
  const preparer=await openBill('test-user-a');
  await preparer.getByRole('button',{name:'Edit payable draft',exact:true}).click();
  await preparer.getByLabel('Hold subcontractor retainage',{exact:true}).check();
  await preparer.getByLabel('Subcontract reference',{exact:true}).fill('SC-104');
  await preparer.getByLabel('Subcontract retainage percent',{exact:true}).fill('11');
  await balances(preparer.getByRole('group',{name:'Subcontractor payment terms'}));
  await preparer.getByRole('button',{name:'Save payable draft',exact:true}).click();
  await preparer.getByText('draft · v2',{exact:true}).waitFor();
  await preparer.getByLabel('Payable review reason',{exact:true}).fill('Checked our subcontract and independently verified the eligible allocation.');
  await preparer.getByRole('button',{name:'Submit payable evidence',exact:true}).click();
  await preparer.getByText('in review · v3',{exact:true}).waitFor();
  const reviewer=await openBill('test-reviewer');
  await balances(reviewer.getByRole('region',{name:'Subcontractor retainage'}).first());
  await reviewer.getByLabel('Payable review reason',{exact:true}).fill('Reviewed the subcontract hold and gross payable.');
  await reviewer.getByLabel('Acknowledge exact payable evidence',{exact:true}).check();
  await reviewer.getByRole('button',{name:'Accept exact payable evidence',exact:true}).click();
  await reviewer.getByText('accepted · v4',{exact:true}).waitFor();
  await nav(reviewer,'Supplier payments');
  await reviewer.getByRole('heading',{name:'Bill capacity'}).waitFor();
  await balances(reviewer.getByRole('region',{name:'Subcontractor retainage'}));
  await reviewer.getByText('Total subcontract retainage held $5.45',{exact:true}).waitFor();
  const reportResponse=await reviewer.request.get(origin+'/v1/supplier-payments/report');
  assert.equal(reportResponse.status(),200);
  const report=await reportResponse.json(),row=report.bills.find(item=>item.id===bill.id);
  assert.equal(row.remainingPreparationCents,'4905');
  assert.equal(row.subcontractRetainage.heldCents,'545');
  assert.equal(report.postedToLedger,false);
  assert.deepEqual(errors,[]);
  console.log('Signed-in Chromium verified bill entry, cent rounding, independent acceptance and supplier payment report capacity.');
} finally {
  await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();
}
