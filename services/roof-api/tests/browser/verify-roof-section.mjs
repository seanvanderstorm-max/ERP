import assert from 'node:assert/strict';
import path from 'node:path';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {serviceTicketFixture} from '../../dist/tests/helpers/service-ticket-fixture.js';
import {registrationValues,sectionCases,sectionPrerequisites,sectionTestApi} from '../../dist/tests/helpers/roof-section-cases.js';

const phase=process.argv[2]??'P7DI',scenario=sectionCases[phase];
assert.ok(scenario,'Unknown roof section scenario '+phase);
assert.equal(process.env.ROOF_BROWSER_SYNTHETIC,'roof_phase2a_synthetic');
for(const key of ['DATABASE_URL','MIGRATION_DATABASE_URL']){
  const {hostname,pathname}=new URL(process.env[key]);
  assert.equal(hostname,'127.0.0.1');assert.equal(pathname,'/roof_phase2a_test');
}
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const issuer=await testIssuer(),f=await serviceTicketFixture(issuer.url),origin='http://127.0.0.1:8894';
let app,browser;
try{
  const before=await f.effects(),api=sectionTestApi(f),register=scenario.kind==='register';
  const seeded=register?null:await sectionPrerequisites(f,phase);
  const values=seeded?.values??registrationValues;
  const schema=await api.get('/forms/'+scenario.kind);
  assert.equal(schema.statusCode,200,schema.body);
  const {form}=schema.json();
  assert.equal(form.kind,scenario.kind);
  const identity=await createIdentityService(f.db.pool,{...identityEnvironment({
    NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'
  }),afterLogin:'/workspace'});
  app=createApp({pool:f.db.pool,identity});await registerWeb(app,path.resolve('../../dist'));await app.listen({host:'127.0.0.1',port:8894});
  browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
  const errors=[];
  const btn=(p,name)=>p.getByRole('button',{name,exact:true});
  const heading=p=>p.getByRole('heading',{name:new RegExp(registrationValues.name)});
  async function desk(subject){
    issuer.control.subject=subject;
    const page=await browser.newPage({timezoneId:'America/Chicago'});
    page.on('pageerror',err=>errors.push(err.message));page.setDefaultTimeout(14000);
    await page.goto(origin+'/workspace');
    await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
    await btn(page.getByRole('navigation',{name:'Main navigation'}),'Jobs').click();
    await btn(page,'Open job').click();
    await page.locator('summary').filter({hasText:'Roof sections'}).click();
    return page;
  }
  const page=await desk('dispatcher');
  if(register){
    await btn(page,'New roof section').click();
  }else{
    await btn(page,'Open roof section').click();
    await page.getByLabel('Section action',{exact:true}).selectOption(scenario.kind);
  }
  const verifyAllowance=phase==='P7GK'||phase==='P7GL';
  const selected=values.allowance??values.use;
  const balancePath=verifyAllowance?api.base+'/'+seeded.section.id+'/allowance-balance/'+selected:null;
  const balanceRead=balancePath?page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===balancePath):null;
  for(const field of form.fields){
    if(!Object.hasOwn(values,field.key))continue;
    const input=page.getByLabel(field.label,{exact:true}),value=String(values[field.key]);
    if(['choice','event-reference','ticket-reference'].includes(field.type))await input.selectOption(value);
    else await input.fill(value);
  }
  if(balanceRead){
    const shown=await balanceRead;assert.equal(shown.status(),200);
    const b=await shown.json(),existing=(await api.get('/'+seeded.section.id+'/history','reader')).json().items;
    const source=existing.find(entry=>entry.id===selected);
    assert.deepEqual([b.sourceId,b.sourceSha256,b.latestSha256,b.revision],[selected,source.sha256,seeded.section.latestSha256,seeded.section.revision]);
    const expected=phase==='P7GK'?4:2;
    assert.deepEqual([b.remaining,b.authorized,b.code,b.unit],[expected,4,'DRAIN-CLEAN','Cleaning']);
    await page.getByRole('status').filter({hasText:'DRAIN-CLEAN · '+expected+' of 4 units remaining (Cleaning).'}).waitFor();
  }
  const route=api.base+(register?'':'/'+seeded.section.id+'/observations/'+scenario.kind);
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===route),
    btn(page,register?'Save roof section':'Save section entry').click()
  ]);
  assert.equal(response.status(),201,await response.text());
  const {section,event}=await response.json();
  assert.equal(event.kind,scenario.kind);assert.deepEqual(event.values,values);
  assert.equal(event.sectionId,section.id);assert.equal(section.latestSha256,event.sha256);
  assert.equal(section.propertyId,f.property.id);
  if(balancePath){
    const after=await page.request.get(origin+balancePath);assert.equal(after.status(),200);
    const b=await after.json();assert.equal(b.sourceId,selected);assert.equal(b.revision,section.revision);assert.equal(b.latestSha256,event.sha256);
    assert.deepEqual([b.authorized,b.used,b.remaining],phase==='P7GK'?[4,2,2]:[4,0,4]);
  }
  const readback=await api.get('/'+section.id+'/history','reader');
  assert.equal(readback.statusCode,200,readback.body);
  assert.deepEqual(readback.json().items[0],event);
  await heading(page).waitFor();
  await page.getByRole('heading',{name:'Section history',exact:true}).waitFor();
  await btn(page,'Back to roof sections').click();
  await btn(page,'Open roof section').click();await heading(page).waitFor();
  if(register){
    const reader=await desk('observer');
    await btn(reader,'Open roof section').click();await heading(reader).waitFor();
    assert.equal(await btn(reader,'New roof section').count(),0);
    assert.equal(await btn(reader,'Save section entry').count(),0);
  }
  assert.deepEqual(await f.effects(),before);assert.deepEqual(errors,[]);
  console.log(phase+' signed-in Chromium verified '+scenario.kind+', property linkage, saved values and history. Financial counts preserved.');
}finally{
  await browser?.close();app?.server.closeAllConnections();await app?.close();await f.close();await issuer.close();
}
