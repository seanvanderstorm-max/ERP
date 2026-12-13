import assert from 'node:assert/strict';
import path from 'node:path';
import {serviceTicketFixture,openingValues} from '../../dist/tests/helpers/service-ticket-fixture.js';
import {dispatchTicket,addDispatchJob} from '../../dist/tests/helpers/service-dispatch-fixture.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';

assert.equal(process.env.ROOF_BROWSER_SYNTHETIC,'roof_phase2a_synthetic');
for(const key of ['DATABASE_URL','MIGRATION_DATABASE_URL']){
  const value=new URL(process.env[key]);
  if(value.hostname!=='127.0.0.1'||value.pathname!=='/roof_phase2a_test')throw Error('Run only on the guarded local synthetic test database');
}
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const issuer=await testIssuer(),f=await serviceTicketFixture(issuer.url),origin='http://127.0.0.1:8893';
let app,browser;
try{
  const before=await f.effects();
  const identity=await createIdentityService(f.db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,
    ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
  app=createApp({pool:f.db.pool,identity});await registerWeb(app,path.resolve('../../dist'));await app.listen({host:'127.0.0.1',port:8893});
  browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
  const page=await browser.newPage({timezoneId:'America/Chicago'}),errors=[];page.setDefaultTimeout(12000);
  page.on('pageerror',error=>errors.push(error.message));
  issuer.control.subject='observer';await page.goto(origin+'/workspace');
  await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
  const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
  const label=name=>page.getByLabel(name,{exact:true});
  await button('Jobs',page.getByRole('navigation',{name:'Main navigation'})).click();await button('Service dispatch').click();
  const q=page.getByRole('region',{name:'Service dispatch',exact:true});
  await q.getByText('No service tickets match these filters.',{exact:true}).waitFor();
  const title='Inspection at the dormer',job=await addDispatchJob(f,'DE-TARGET');
  const original=await dispatchTicket(f,f.job,{...openingValues,subject:title,priority:'urgent',followUpOn:'2025-05-03'});
  const target=await dispatchTicket(f,job,{...openingValues,subject:title,priority:'routine',reportedBy:'Target job site supervisor',followUpOn:null});
  assert.equal(original.number,1);assert.equal(target.number,1);
  await target.record('triage',{reviewedOn:'2025-05-01',assessment:'Approach from east side of target job',category:'Repair',priority:'Urgent'});
  for(let i=1;i<=10;i++)await dispatchTicket(f,f.job,{...openingValues,subject:'Unrelated call '+i,priority:'urgent',followUpOn:'2025-05-03'});
  const foreign=await addDispatchJob(f,'HIDDEN-BRANCH','offsite');
  await dispatchTicket(f,foreign,{...openingValues,subject:'Restricted branch service report'},'offsite');
  await label('Compare due dates to').fill('2025-05-05');
  await label('Dispatch priority').selectOption('urgent');await label('Tickets per page').selectOption('10');
  await label('Follow-up due').selectOption('undated');
  const targetRow=q.getByRole('article').filter({hasText:'DE-TARGET'});
  await targetRow.waitFor();assert.equal(await q.getByRole('article').count(),1);
  await label('Follow-up due').selectOption('overdue');
  await q.getByRole('article').first().waitFor();
  await q.getByRole('article').nth(9).waitFor();assert.equal(await targetRow.count(),0);
  await label('Follow-up due').selectOption('all');
  await button('Next dispatch page',q).click();await targetRow.waitFor();
  assert.ok((await targetRow.textContent()).includes(title));
  const opened=page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname==='/v1/jobs/'+job.id+'/service-tickets/'+target.id);
  await button('Open service ticket',targetRow).click();assert.equal((await opened).status(),200);
  await page.getByRole('heading',{name:title,exact:true}).waitFor();
  await page.getByText('Target job site supervisor',{exact:true}).waitFor();
  await page.getByText('Approach from east side of target job',{exact:true}).waitFor();
  assert.equal(await button('New service ticket').count(),0);
  await button('Back to dispatch').click();await targetRow.waitFor();
  assert.equal(await label('Dispatch priority').inputValue(),'urgent');assert.equal(await label('Compare due dates to').inputValue(),'2025-05-05');
  assert.equal(await label('Tickets per page').inputValue(),'10');assert.equal(await q.getByRole('article').count(),2);
  assert.equal(await button('Previous dispatch page',q).isEnabled(),true);
  assert.equal(await q.getByText('Restricted branch service report',{exact:true}).count(),0);
  if(process.argv.includes('--search')){
    await q.getByRole('searchbox',{name:'Find a service ticket',exact:true}).fill('de-target');
    const search=page.waitForRequest(r=>r.url().endsWith('/v1/service-dispatch/search'));
    await button('Search tickets',q).click();
    const sent=await search;
    assert.equal(sent.method(),'POST');assert.equal(sent.postDataJSON().q,'de-target');
    assert.ok(sent.headers()['x-csrf-token']);assert.equal((await sent.response()).status(),200);
    await targetRow.waitFor();assert.equal(await q.getByRole('article').count(),1);
    assert.equal(await button('Previous dispatch page',q).isEnabled(),false);
    await button('Open service ticket',targetRow).click();await page.getByText('Target job site supervisor',{exact:true}).waitFor();
    await button('Back to dispatch').click();await targetRow.waitFor();assert.equal(await q.getByRole('searchbox',{name:'Find a service ticket',exact:true}).inputValue(),'de-target');
    await q.getByRole('searchbox',{name:'Find a service ticket',exact:true}).fill('Restricted branch service report');
    await button('Search tickets',q).click();await q.getByText('No service tickets match these filters.',{exact:true}).waitFor();
    await button('Show open tickets',q).click();await q.getByRole('article').nth(9).waitFor();
    assert.equal(await q.getByRole('searchbox',{name:'Find a service ticket',exact:true}).inputValue(),'');
  }
  assert.deepEqual(await f.effects(),before);assert.deepEqual(errors,[]);
  console.log('P7DE signed-in Chromium verified an empty dispatch desk, overdue versus undated, two first tickets on different jobs, exact read-only ticket detail, and return to the same filtered page.');
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await f.close();await issuer.close();}
