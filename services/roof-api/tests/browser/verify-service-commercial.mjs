import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {verifyServiceSaveRecovery} from './verify-service-save-recovery.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {billingCases,billingFixture,billingSetup} from '../../dist/tests/helpers/service-billing-cases.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';

const phase=process.argv[2],scenario=billingCases[phase];
assert.ok(scenario,'Unknown private billing phase '+phase);
assert.equal(process.env.ROOF_BROWSER_SYNTHETIC,'roof_phase2a_synthetic');
for(const key of ['DATABASE_URL','MIGRATION_DATABASE_URL']){
  const url=new URL(process.env[key]);assert.equal(url.hostname,'127.0.0.1');assert.equal(url.pathname,'/roof_phase2a_test');
}
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const origin='http://127.0.0.1:8896',issuer=await testIssuer(),fixture=await billingFixture(issuer.url);
let app,browser;
try{
  const {f}=fixture,before=await f.effects(),s=await billingSetup(fixture,phase),actor=scenario.actor??'writer';
  const definition=await s.get('/forms/'+scenario.kind,actor);assert.equal(definition.statusCode,200,definition.body);
  const {form}=definition.json();
  const identity=await createIdentityService(f.db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,
    ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
  app=createApp({pool:f.db.pool,identity});await registerWeb(app,path.resolve('../../dist'));await app.listen({host:'127.0.0.1',port:8896});
  browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
  const errors=[];
  async function desk(subject){
    issuer.control.subject=subject;
    const page=await browser.newPage({timezoneId:'America/Chicago'});page.setDefaultTimeout(14000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(origin+'/workspace');
    await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
    const btn=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
    await btn('Jobs',page.getByRole('navigation',{name:'Main navigation'})).click();
    await btn('Open job').click();await page.locator('summary').filter({hasText:'Service tickets'}).click();
    await btn('Open ticket').click();
    return page;
  }
  const page=await desk('billing-'+actor);
  const summary=page.locator('summary').filter({hasText:'Service billing'});
  await summary.click();
  await page.getByLabel('Billing action',{exact:true}).selectOption(scenario.kind);
  for(const field of form.fields){
    if(!Object.hasOwn(s.values,field.key)||s.values[field.key]===null)continue;
    const input=page.getByLabel(field.label,{exact:true});
    const raw=s.values[field.key];
    if(await input.evaluate(el=>el.tagName==='SELECT'))await input.selectOption(String(raw));
    else if(field.key.endsWith('Cents'))await input.fill((Number(raw)/100).toFixed(2));
    else await input.fill(String(raw));
  }
  const eventPath=s.base+'/observations/'+scenario.kind;
  const [saved]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===eventPath),
    page.getByRole('button',{name:'Save billing entry',exact:true}).click()]);
  assert.equal(saved.status(),201,await saved.text());
  const {event}=await saved.json();assert.equal(event.kind,scenario.kind);assert.deepEqual(event.values,s.values);
  if(scenario.amountCents!==undefined)assert.equal(event.amountCents,scenario.amountCents);
  await page.getByRole('heading',{name:'Billing history',exact:true}).waitFor();
  assert.deepEqual((await s.get('/history?limit=1','view')).json().items,[event]);
  if(phase==='P7EN'){
    const crew=await desk('dispatcher');
    await crew.getByRole('heading',{name:'Ticket history',exact:true}).waitFor();
    assert.equal(await crew.locator('summary').filter({hasText:'Service billing'}).count(),0);
    assert.equal(await crew.getByText(s.values.source,{exact:true}).count(),0);
  }
  if(phase==='P7ES')await verifyServiceSaveRecovery(page,s,f);
  assert.deepEqual(await f.effects(),before);assert.deepEqual(errors,[]);
  console.log(phase+' headless Chromium saved '+scenario.kind+' as the scoped '+actor+', verified private history and unchanged financial books.');
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await fixture.close();await issuer.close();}
if(phase==='P7ES')execFileSync(process.execPath,[fileURLToPath(new URL('./verify-service-ticket.mjs',import.meta.url)),'P7ER'],{stdio:'inherit'});
