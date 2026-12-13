import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {billingFixture} from '../../dist/tests/helpers/billing-fixture.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {withScope} from '../../dist/src/db/scope.js';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {provisionMembership,operatingGrants} from '../../dist/scripts/provision-identity.js';
import {proposalHash} from '../../dist/src/proposals/presentation.js';

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_wip_synthetic')throw Error('A marked synthetic WIP browser database is required');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const db=await setupDatabase(),issuer=await testIssuer(),origin='http://127.0.0.1:8868';
let app,browser;
try{
  const f=await billingFixture(db),contract=await withScope(db.owner,f.writer,async c=>(await c.query('SELECT id FROM roof_ops.contract WHERE job_id=$1',[f.job.id])).rows[0].id);
  const base='/v1/contracts/'+contract+'/commercial-wip/';
  for(const subject of ['test-user-a','test-reviewer']){
    await provisionMembership(db.owner,{issuer:issuer.url,subject,tenantId:f.writer.tenantId,entityId:f.writer.entityId,branchIds:f.writer.branchIds,
      grants:[...operatingGrants,'commercial-schedules:read'],operator:'wip-browser',reason:'Synthetic WIP approval verification'});
  }
  const identity=await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,
    ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
  app=createApp({pool:db.pool,identity});await registerWeb(app,process.env.ROOF_WIP_WEB??path.resolve('../../dist'));
  await app.listen({host:'127.0.0.1',port:8868});
  browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
  const errors=[];
  async function login(subject){
    issuer.control.subject=subject;const p=await browser.newPage();p.setDefaultTimeout(15000);
    p.on('pageerror',e=>errors.push(e.message));
    await p.goto(origin+'/workspace');await p.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
    await p.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Contracts',exact:true}).click();
    await p.getByRole('button',{name:'Open contract',exact:true}).click();return p;
  }
  const writer=await login('test-user-a'),reviewer=await login('test-reviewer');
  const dollars=n=>String(n/100n)+'.'+String(n%100n).padStart(2,'0');
  const response=await writer.request.get(origin+base+'forecast');assert.equal(response.status(),200);
  const net=BigInt((await response.json()).basis.netSalesCents),projection=net*8n/10n,actual=net*32n/100n;
  async function open(page,title){
    const panel=page.getByRole('region',{name:title,exact:true});await panel.getByRole('button',{name:'Open '+title,exact:true}).click();return panel;
  }
  async function submit(page,panel,kind,button){
    const [res]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===base+kind&&r.request().method()==='POST'),
      panel.getByRole('button',{name:button,exact:true}).click()]);
    assert.ok(res.ok(),await res.text());
  }
  async function review(kind,title,fill){
    const entry=await open(writer,title);await entry.getByLabel('Cutoff date',{exact:true}).fill(f.day);
    await fill(entry);
    const evidence=entry.getByRole('combobox',{name:/^Job evidence/});
    assert.ok((await evidence.locator('option').evaluateAll(items=>items.map(x=>x.value))).includes(f.file.version.id),'Current clean job document listed for WIP');
    await evidence.selectOption(f.file.version.id);
    await entry.getByLabel('Preparation notes',{exact:true}).fill('Checked the source and reporting period');
    await submit(writer,entry,kind,'Save '+title+' draft');
    await entry.getByLabel('Submission reason',{exact:true}).fill('Submitted for independent review');
    await submit(writer,entry,kind,'Submit saved '+title);
    const decision=await open(reviewer,title);await decision.getByLabel('Decision reason',{exact:true}).fill('Independent controller verified the source and calculation');
    await submit(reviewer,decision,kind,'Accept '+title);
    const result=await reviewer.request.get(origin+base+kind);return (await result.json()).effective;
  }
  const budget=await review('forecast','WIP forecast',async p=>{
    await p.getByLabel('Forecast eligible cost at completion (USD)').fill(dollars(projection));
    await p.getByLabel('Accounting policy reference').fill('Controller policy 24');
    await p.getByLabel('Eligibility rules for actual and forecast costs').fill('Installed eligible costs by job');
    await p.getByLabel('Excluded costs, disputed items and pending changes').fill('Pending changes and disputed work');
  });
  const earned=await review('measurement','WIP earned review',async p=>{
    await p.getByLabel('Cumulative cost source').selectOption('document');
    await p.getByLabel('Documented register total (USD, zero for posted costs)').fill(dollars(actual));
    await p.getByLabel('Cost register or posted cost review reference').fill('Controller cost register 24');
    await p.getByLabel('How cost eligibility and cutoff were verified').fill('Matched eligible work against the approved month-end register');
  });
  assert.equal(earned.result.forecast.sha256,budget.sha256);
  const bill=await review('billing','WIP billing reconciliation',async p=>{
    await p.getByLabel('Cumulative billings source').selectOption('document');
    await p.getByLabel('Documented billings before tax (USD, zero for posted billings)').fill(dollars(net/2n));
    await p.getByLabel('Retainage already included in gross billings (USD)').fill(dollars(net/20n));
    await p.getByLabel('Billing register or posted invoice reference').fill('Billing batch 24');
    await p.getByLabel('Cutoff and reconciliation findings').fill('Gross cumulative billings contain retained amounts once');
  });
  assert.equal(bill.result.measurement.sha256,earned.sha256);assert.equal(bill.result.position,'Overbilled');
  await reviewer.getByLabel('Pack cutoff date',{exact:true}).fill(f.day);
  const [download]=await Promise.all([reviewer.waitForEvent('download'),reviewer.getByRole('button',{name:'Download WIP reconciliation pack',exact:true}).click()]);
  const pack=JSON.parse(await fs.readFile(await download.path(),'utf8'));
  assert.equal(pack.report.accepted.length,3);assert.equal(pack.report.latest.billing.sha256,bill.sha256);
  assert.equal(pack.sha256,proposalHash(pack.report));assert.deepEqual(errors,[]);
  console.log('Signed-in Chromium: two users prepared, submitted and approved 3 WIP reviews and downloaded the verified three-revision pack; zero page exceptions.');
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();}
