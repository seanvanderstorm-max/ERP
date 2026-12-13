import assert from 'node:assert/strict';
import path from 'node:path';
import {wipFixture} from '../../dist/tests/helpers/wip-review-fixture.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {provisionMembership} from '../../dist/scripts/provision-identity.js';

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_month_end_synthetic')throw Error('A marked synthetic browser database is required');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const fixture=await wipFixture(),issuer=await testIssuer(),origin='http://127.0.0.1:8868';
let app,browser;
try{
  const {writer}=fixture;
  const subject='test-user-a';
  await provisionMembership(fixture.db.owner,{issuer:issuer.url,subject,tenantId:writer.tenantId,entityId:writer.entityId,
    branchIds:writer.branchIds,grants:writer.grants,operator:'browser-test',reason:'Read synthetic month-end records'});
  const identity=await createIdentityService(fixture.db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,
    ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
  app=createApp({pool:fixture.db.pool,identity});
  await registerWeb(app,path.resolve('../../dist'));
  await app.listen({host:'127.0.0.1',port:8868});
  browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
  issuer.control.subject=subject;
  const page=await browser.newPage(),errors=[];
  page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/workspace');
  await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Contracts',exact:true}).click();
  await page.getByRole('button',{name:'Open contract',exact:true}).click();
  const panel=page.getByRole('region',{name:'Month-end readiness'});
  const review=async()=>{
    const [response]=await Promise.all([
      page.waitForResponse(r=>new URL(r.url()).pathname==='/v1/contracts/'+fixture.id+'/month-end-readiness'),
      panel.getByRole('button',{name:'Review month-end readiness'}).click()
    ]);
    assert.equal(response.status(),200,await response.text());return response.json();
  };
  const fresh=await review();
  assert.ok(fresh.steps.every(s=>s.status==='missing'));
  await panel.getByText('0 of 6 steps approved', {exact:false}).waitFor();
  assert.equal(await panel.getByText('No entry',{exact:true}).count(),6);
  await fixture.approve('forecast',fixture.forecastInput());
  const updated=await review();
  const forecast=updated.steps.find(s=>s.key==='forecast');
  assert.equal(forecast.status,'approved');
  await panel.getByText('1 of 6 steps approved',{exact:false}).waitFor();
  await panel.getByText('Latest entry · revision '+forecast.latest.revision,{exact:true}).click();
  await panel.getByText(forecast.approved.sha256,{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('Signed-in Chromium verified six missing entries on a new converted job, a separately approved forecast, and its source checksum.');
} finally {
  await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await fixture.close();
}
