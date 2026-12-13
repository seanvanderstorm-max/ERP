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
  page.on('pageerror',e=>errors.push(e.message));
  issuer.control.subject='observer';await page.goto(origin+'/workspace');
  await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
  const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
  const label=name=>page.getByLabel(name,{exact:true});
  await button('Jobs',page.getByRole('navigation',{name:'Main navigation'})).click();await button('Service dispatch').click();
  const queue=page.getByRole('region',{name:'Service dispatch',exact:true});
  const review=page.getByRole('region',{name:'Service operations review',exact:true});
  const actions=['Show all tickets','Show open tickets','Show closed tickets','Show urgent tickets','Show overdue tickets',
    'Show tickets due on selected date','Show tickets on hold','Show undated tickets'];
  const card=index=>button(actions[index],review);
  await queue.getByText('No service tickets match these filters.',{exact:true}).waitFor();
  await card(7).waitFor();
  for(const [i] of actions.entries())assert.equal(await card(i).locator('strong').textContent(),'0');
  assert.equal(await card(3).locator('small').textContent(),'— · no open tickets');
  assert.equal(await card(1).locator('small').textContent(),'— · no tickets');

  const date='2025-05-05',targetJob=await addDispatchJob(f,'DG-TARGET');
  const active=await dispatchTicket(f,targetJob,{...openingValues,subject:'Replace west flashing',priority:'urgent',followUpOn:null});
  await active.record('weather_hold',{reason:'Rain',startedOn:'2025-05-01',checkOn:date,impact:'Delay roof access until dry'});
  for(let i=1;i<=11;i++)await dispatchTicket(f,f.job,{...openingValues,subject:'Earlier callback '+i,priority:'routine',followUpOn:'2025-05-04'});
  const closed=await dispatchTicket(f,targetJob,{...openingValues,subject:'Closed roof report',priority:'urgent',followUpOn:null});
  await closed.record('close',{closedOn:date,disposition:'Referred to another provider',reviewedBy:'Office',summary:'Referred to roofer'});
  const privateJob=await addDispatchJob(f,'RESTRICTED-DG','offsite');
  await dispatchTicket(f,privateJob,{...openingValues,subject:'Restricted branch roof report'},'offsite');
  await label('Compare due dates to').fill(date);await card(0).getByText('13',{exact:true}).waitFor();
  const counts=[13,12,1,1,11,1,1,0];
  for(const [i,count] of counts.entries())assert.equal(await card(i).locator('strong').textContent(),String(count));
  assert.equal(await card(6).locator('small').textContent(),'8.3% of open tickets');
  assert.equal(await card(2).locator('small').textContent(),'7.7% of all tickets');
  const rows=queue.getByRole('article');
  await label('Tickets per page').selectOption('10');await label('Dispatch priority').selectOption('routine');
  await label('Follow-up due').selectOption('overdue');await rows.nth(9).waitFor();
  await button('Next dispatch page',queue).click();await rows.first().waitFor();
  assert.equal(await rows.count(),1);assert.ok((await rows.first().textContent()).includes('Earlier callback'));
  assert.equal(await button('Previous dispatch page',queue).isEnabled(),true);
  for(const i of [6,3,5]){
    await card(i).click();const target=rows.filter({hasText:'DG-TARGET'});await target.waitFor();
    assert.equal(await rows.count(),1);assert.ok((await target.textContent()).includes('Replace west flashing'));
    assert.equal(await card(i).getAttribute('aria-pressed'),'true');
    assert.equal(await label('Dispatch priority').inputValue(),i===3?'urgent':'all');
    assert.equal(await label('Weather hold').inputValue(),i===6?'held':'all');
    assert.equal(await label('Follow-up due').inputValue(),i===5?'today':'all');
    assert.equal(await label('Compare due dates to').inputValue(),date);
    assert.equal(await button('Previous dispatch page',queue).isEnabled(),false);
  }
  await card(2).click();await rows.getByText('Closed roof report',{exact:true}).waitFor();assert.equal(await rows.count(),1);
  assert.equal(await label('Dispatch status').inputValue(),'closed');
  await card(7).click();await queue.getByText('No service tickets match these filters.',{exact:true}).waitFor();
  await label('Compare due dates to').fill('2025-05-06');await card(4).getByText('12',{exact:true}).waitFor();
  assert.equal(await card(5).locator('strong').textContent(),'0');
  assert.equal(await queue.getByText('Restricted branch roof report',{exact:true}).count(),0);
  assert.deepEqual(await f.effects(),before);assert.deepEqual(errors,[]);
  console.log('P7DG signed-in Chromium verified empty denominators, scoped totals and shares, overlapping weather/priority/date drilldowns from a filtered second page, closed and undated queues, and due-date changes.');
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await f.close();await issuer.close();}
