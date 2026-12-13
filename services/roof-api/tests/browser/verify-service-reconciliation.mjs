import assert from 'node:assert/strict';
import path from 'node:path';
import {billingFixture,billingSetup} from '../../dist/tests/helpers/service-billing-cases.js';
import {addDispatchJob,dispatchTicket} from '../../dist/tests/helpers/service-dispatch-fixture.js';
import {openingValues} from '../../dist/tests/helpers/service-ticket-fixture.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';

const phase=process.argv[2];assert.ok(['P7FQ','P7FR'].includes(phase));
assert.equal(process.env.ROOF_BROWSER_SYNTHETIC,'roof_phase2a_synthetic');
for(const key of ['DATABASE_URL','MIGRATION_DATABASE_URL']){
  const url=new URL(process.env[key]);assert.equal(url.hostname,'127.0.0.1');assert.equal(url.pathname,'/roof_phase2a_test');
}
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const issuer=await testIssuer(),fixture=await billingFixture(issuer.url),origin='http://127.0.0.1:8896';
let app,browser;
try{
  const {f}=fixture,before=await f.effects(),s=await billingSetup(fixture,'P7EN');
  const response=await s.post(s.scenario.kind,await s.command(s.values));assert.equal(response.statusCode,201,response.body);
  const event=response.json().event;
  const identity=await createIdentityService(f.db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,
    ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
  app=createApp({pool:f.db.pool,identity});await registerWeb(app,path.resolve('../../dist'));await app.listen({host:'127.0.0.1',port:8896});
  browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
  const errors=[];
  const button=(name,scope)=>scope.getByRole('button',{name,exact:true});
  async function signIn(subject){
    issuer.control.subject=subject;
    const page=await browser.newPage({timezoneId:'America/Chicago'});page.setDefaultTimeout(14000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
    await button('Jobs',page.getByRole('navigation',{name:'Main navigation'})).click();
    return page;
  }
  const page=await signIn('billing-view');
  const exact=(pathname)=>r=>r.request().method()==='GET'&&new URL(r.url()).pathname===pathname;
  const report=s.base+'/position';
  const loadReport=page.waitForResponse(exact(report));
  if(phase==='P7FQ'){
    await button('Open job',page).click();await page.locator('summary').filter({hasText:'Service tickets'}).click();
    await button('Open ticket',page).click();await page.locator('summary').filter({hasText:'Service billing'}).click();
    await button('Billing reconciliation',page).click();
  }else{
    const hidden=await addDispatchJob(f,'OTHER-BRANCH','offsite');
    const outside=await dispatchTicket(f,hidden,{...openingValues,subject:'Other branch billing source'},'offsite');
    const unpriced=await dispatchTicket(f,f.job,{...openingValues,subject:'Unpriced field ticket'});
    for(const [t,technician] of [[unpriced,'Fixture in-branch technician'],[outside,'Fixture other-branch technician']])await t.record('labor_time',{
      technician,workedOn:'2025-05-01',startTime:'09:30',endTime:'10:30',work:'Pending costing.'});
    await button('Service billing queue',page).click();
    const filter=page.getByLabel('Billing status',{exact:true});
    await filter.selectOption('unpriced');await page.getByText('Unpriced field ticket',{exact:true}).waitFor();
    assert.equal(await page.getByText('Other branch billing source',{exact:true}).count(),0);
    await page.getByLabel('Tickets per page',{exact:true}).selectOption('10');
    await filter.selectOption('unallocated');
    await page.getByText(openingValues.subject,{exact:true}).waitFor();
    assert.equal(await page.getByText('Unpriced field ticket',{exact:true}).count(),0);
    await button('Open billing reconciliation',page).click();
  }
  assert.equal((await loadReport).status(),200);
  const region=page.getByRole('region',{name:'Billing reconciliation',exact:true});
  const filtered=page.waitForResponse(r=>exact(report+'/sources')(r)&&new URL(r.url()).searchParams.get('category')==='actual');
  await region.getByLabel('Evidence category',{exact:true}).selectOption('actual');
  const actual=await filtered;assert.equal(actual.status(),200);
  const sources=(await actual.json()).items;
  assert.deepEqual(sources.map(row=>row.id),[event.id]);
  const sourceUrl=report+'/sources/'+event.id;
  const loaded=page.waitForResponse(exact(sourceUrl));
  const row=region.getByRole('article').filter({hasText:sources[0].title});
  await button('Open evidence',row).click();
  const detail=await loaded;assert.equal(detail.status(),200,await detail.text());
  assert.equal(new URL(detail.url()).searchParams.get('expectedSha256'),event.sha256);
  await region.getByText(s.values.source,{exact:true}).waitFor();
  const financial=(await detail.json()),labor=s.events.get('P7EL'),ref=financial.references.labor;
  assert.equal(financial.event.sha256,event.sha256);assert.equal(financial.stream,'commercial');
  assert.equal(ref.id,labor.id);assert.equal(ref.sha256,labor.sha256);assert.equal(ref.stream,'field');
  const openLabor=page.waitForResponse(exact(report+'/sources/'+labor.id));
  await button(ref.title+' · Field #'+ref.revision,region).click();
  const physical=await openLabor;assert.equal(physical.status(),200);
  assert.equal(new URL(physical.url()).searchParams.get('expectedSha256'),labor.sha256);
  const raw=await physical.json();assert.equal(raw.stream,'field');assert.deepEqual(raw.event,labor);
  assert.ok(!('amountCents' in raw.event)&&!('rateCents' in raw.event.values));
  await region.getByText(labor.values.work,{exact:true}).waitFor();
  assert.equal(await region.getByText(s.values.source,{exact:true}).count(),0);
  const fieldDetail=region.locator('section').filter({has:page.getByRole('heading',{name:ref.title,exact:true})}).last();
  await fieldDetail.waitFor();assert.doesNotMatch(await fieldDetail.innerText(),/Hourly labor cost|\$\d/);
  const returnToPrice=page.waitForResponse(exact(sourceUrl));
  await button('Back to previous evidence',region).click();
  const restored=await returnToPrice;assert.equal(restored.status(),200);
  assert.equal(new URL(restored.url()).searchParams.get('expectedSha256'),event.sha256);
  await region.getByText(s.values.source,{exact:true}).waitFor();
  await button('Back to billing reconciliation',region).click();
  if(phase==='P7FR'){
    await button('Back to billing queue',page).click();
    assert.equal(await page.getByLabel('Billing status',{exact:true}).inputValue(),'unallocated');
    assert.equal(await page.getByLabel('Tickets per page',{exact:true}).inputValue(),'10');
    await page.getByText(openingValues.subject,{exact:true}).waitFor();
    assert.equal(await page.getByText('Unpriced field ticket',{exact:true}).count(),0);
  }
  const crew=await signIn('dispatcher');
  assert.equal(await button('Service billing queue',crew).count(),0);
  const denied=await crew.request.get(origin+report);assert.equal(denied.status(),403);
  assert.deepEqual(errors,[]);assert.deepEqual(await f.effects(),before);
  console.log(phase+' headless Chromium authenticated the finance reader and field worker, opened the exact source for the priced ticket, and confirmed the billing-book counts.');
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await fixture.close();await issuer.close();}
