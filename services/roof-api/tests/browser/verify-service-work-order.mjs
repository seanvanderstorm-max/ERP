import assert from 'node:assert/strict';
import path from 'node:path';
import {serviceTicketFixture} from '../../dist/tests/helpers/service-ticket-fixture.js';
import {crewPrivate,crewTicket} from '../../dist/tests/helpers/crew-work-order-fixture.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';

assert.equal(process.env.ROOF_BROWSER_SYNTHETIC,'roof_phase2a_synthetic');
for(const key of ['DATABASE_URL','MIGRATION_DATABASE_URL']){
  const u=new URL(process.env[key]);
  if(u.hostname!=='127.0.0.1'||u.pathname!=='/roof_phase2a_test')throw Error('Use the dedicated local synthetic test database');
}
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const issuer=await testIssuer(),f=await serviceTicketFixture(issuer.url),origin='http://127.0.0.1:8893';
let app,browser;
try{
  const {ticket,prepare,currentScope,authorize}=await crewTicket(f),{scope}=await prepare();await authorize(scope.id,'Authorized');
  const before=await f.effects(),start=ticket.head(),apiPath=f.path+'/'+ticket.id+'/work-order';
  const identity=await createIdentityService(f.db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,
    ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
  app=createApp({pool:f.db.pool,identity});await registerWeb(app,path.resolve('../../dist'));await app.listen({host:'127.0.0.1',port:8893});
  browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
  const page=await browser.newPage({timezoneId:'America/Chicago'}),errors=[];page.setDefaultTimeout(12000);
  page.on('pageerror',err=>errors.push(err.message));issuer.control.subject='observer';
  await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
  const button=(name,container=page)=>container.getByRole('button',{name,exact:true});
  await button('Jobs',page.getByRole('navigation',{name:'Main navigation'})).click();await button('Open job').click();
  await page.getByText('Service tickets',{exact:true}).first().click();await button('Open ticket').click();
  const [preview]=await Promise.all([
    page.waitForResponse(r=>new URL(r.url()).pathname===apiPath),button('Prepare crew work order').click(),
  ]);
  assert.equal(preview.status(),200);const digest=(await preview.json()).sha256;
  await page.evaluate(()=>{
    const open=window.open.bind(window);window.printedWorkOrders=[];
    window.open=(...args)=>{
      const copy=open(...args);
      if(copy)copy.print=()=>window.printedWorkOrders.push({text:copy.document.body.innerText,html:copy.document.body.innerHTML,
        controls:copy.document.querySelectorAll('nav,button,textarea,form,script,input').length,hasOpener:copy.opener!==null});
      return copy;
    };
  });
  const pinnedResponse=()=>page.waitForResponse(r=>new URL(r.url()).pathname===apiPath&&new URL(r.url()).searchParams.get('expectedSha256')===digest);
  const [popup,rechecked]=await Promise.all([page.waitForEvent('popup'),pinnedResponse(),button('Print crew work order').click()]);
  assert.equal(rechecked.status(),200);
  await page.waitForFunction(()=>window.printedWorkOrders.length===1);
  const [printed]=await page.evaluate(()=>window.printedWorkOrders);
  for(const needed of ['Crew work order','SVC-1','Exterior flashing repair','55 Service Way','Fort Worth','76102','Morgan','2025-06-04','Afternoon','East walkway','North driveway',currentScope.work])
    assert.ok(printed.text.includes(needed),'Missing from the actual print document: '+needed);
  assert.match(printed.text,/urgent/i);assert.match(printed.text,/weather hold/i);
  assert.equal(printed.hasOpener,false);assert.equal(printed.controls,0);
  for(const sentinel of [...Object.values(crewPrivate),'Superseded private proposal','Old parking','Previous tech',f.job.id,ticket.id,digest,start.latestSha256])
    assert.ok(!printed.html.includes(sentinel),'Private data in print document: '+sentinel);
  assert.doesNotMatch(printed.html,/[a-f\d]{64}|[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}/i);await popup.close();
  assert.equal((await f.get('/'+ticket.id)).json().ticket.revision,start.revision);
  await authorize(scope.id,'Declined');
  const [stale]=await Promise.all([pinnedResponse(),button('Print crew work order').click()]);
  assert.equal(stale.status(),409);assert.equal(await page.evaluate(()=>window.printedWorkOrders.length),1);
  await page.getByRole('alert').first().waitFor();
  await button('Refresh work order').click();
  await button('Print crew work order').waitFor();
  const [latestCopy]=await Promise.all([page.waitForEvent('popup'),button('Print crew work order').click()]);
  await page.waitForFunction(()=>window.printedWorkOrders.length===2);
  const latest=await page.evaluate(()=>window.printedWorkOrders[1]);
  assert.ok(!latest.text.includes(currentScope.work),'Declined scope printed');assert.ok(latest.text.includes('55 Service Way'));await latestCopy.close();
  assert.deepEqual(await f.effects(),before);assert.deepEqual(errors,[]);
  console.log('P7DF signed-in Chromium verified the isolated crew print document, exact selected site and current authorized scope, absence of internal notes, and a stopped stale reprint after authorization changed.');
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await f.close();await issuer.close();}
