import assert from 'node:assert/strict';
import path from 'node:path';
import {displayMiles,isMileageField,mileageLabel} from '../../../../src/lib/service-mileage.mjs';
import {serviceTicketFixture,openingValues} from '../../dist/tests/helpers/service-ticket-fixture.js';
import {serviceCases,sampleFields,servicePrerequisites} from '../../dist/tests/helpers/service-ticket-cases.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';

const phase=process.argv[2]??'P7CB',scenario=serviceCases[phase];
assert.ok(scenario,'Unknown service ticket test case '+phase);
assert.equal(process.env.ROOF_BROWSER_SYNTHETIC,'roof_phase2a_synthetic');
for(const key of ['DATABASE_URL','MIGRATION_DATABASE_URL']){
  const value=new URL(process.env[key]);
  if(value.hostname!=='127.0.0.1'||value.pathname!=='/roof_phase2a_test')throw Error('Run only on the dedicated local synthetic test database');
}
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const issuer=await testIssuer(),f=await serviceTicketFixture(issuer.url),origin='http://127.0.0.1:8892';
let app,browser;
try{
  const opening=scenario.kind==='intake',before=await f.effects();
  const previous=opening?null:await servicePrerequisites(f,phase);
  const values=opening?sampleFields(scenario.values,new Map()):previous.values;
  const form=await f.get('/forms/'+scenario.kind);
  assert.equal(form.statusCode,200,form.body);
  const descriptor=form.json().form;
  assert.equal(descriptor.kind,scenario.kind);
  const identity=await createIdentityService(f.db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,
    ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
  app=createApp({pool:f.db.pool,identity});await registerWeb(app,path.resolve('../../dist'));await app.listen({host:'127.0.0.1',port:8892});
  browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
  const errors=[];
  async function openDesk(subject){
    issuer.control.subject=subject;
    const page=await browser.newPage({timezoneId:'America/Chicago'});page.setDefaultTimeout(12000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
    await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Jobs',exact:true}).click();
    await page.getByRole('button',{name:'Open job',exact:true}).click();
    await page.getByText('Service tickets',{exact:true}).first().click();
    return page;
  }
  const page=await openDesk('dispatcher');
  const button=name=>page.getByRole('button',{name,exact:true});
  if(opening)await button('New service ticket').click();
  else{
    await button('Open ticket').click();
    await page.getByLabel('Ticket action',{exact:true}).selectOption(scenario.kind);
  }
  for(const field of descriptor.fields){
    if(!Object.hasOwn(values,field.key)||values[field.key]===null)continue;
    const input=page.getByLabel(mileageLabel(field),{exact:true}),value=isMileageField(field.key)?displayMiles(values[field.key]):String(values[field.key]);
    if(field.type==='choice'||field.type==='event-reference')await input.selectOption(value);
    else await input.fill(value);
  }
  const suffix=opening?'':'/'+previous.ticket.id+'/observations/'+scenario.kind;
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===f.path+suffix),
    button(opening?'Save service ticket':'Record action').click(),
  ]);
  assert.equal(response.status(),201,await response.text());
  const {ticket,event}=await response.json();assert.equal(event.kind,scenario.kind);
  assert.deepEqual(event.values,values);
  if(scenario.summary!==undefined)assert.equal(event.summary,scenario.summary);
  assert.equal(ticket.status,scenario.status??'open');assert.equal(ticket.latestSha256,event.sha256);
  const history=await f.get('/'+ticket.id+'/history');assert.equal(history.statusCode,200,history.body);assert.deepEqual(history.json().items[0],event);
  await page.getByRole('heading',{name:openingValues.subject,exact:true}).waitFor();
  await page.getByText('Ticket history',{exact:true}).first().waitFor();
  await button('Back to service tickets').click();await button('Open ticket').click();
  await page.getByRole('heading',{name:openingValues.subject,exact:true}).waitFor();
  if(phase==='P7CL'){
    const {checkTicketRecovery}=await import('./service-ticket-recovery.mjs');
    await checkTicketRecovery(page,f,ticket,descriptor,values);
  }
  if(opening){
    const observer=await openDesk('observer');
    await observer.getByRole('button',{name:'Open ticket',exact:true}).click();
    await observer.getByRole('heading',{name:openingValues.subject,exact:true}).waitFor();
    assert.equal(await observer.getByRole('button',{name:'New service ticket',exact:true}).count(),0);
    assert.equal(await observer.getByRole('button',{name:'Record action',exact:true}).count(),0);
  }
  assert.deepEqual(await f.effects(),before);assert.deepEqual(errors,[]);
  console.log(phase+' signed-in Chromium verified '+scenario.kind+', its source job, persisted history and financial counts.');
}finally{
  await browser?.close();app?.server.closeAllConnections();await app?.close();await f.close();await issuer.close();
}
