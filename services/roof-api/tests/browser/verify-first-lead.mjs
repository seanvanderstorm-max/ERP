import assert from 'node:assert/strict';
import path from 'node:path';
import {setupDatabase,countScopedRows} from '../../dist/tests/helpers/database.js';
import {branchAId,tenantAWriter} from '../../dist/tests/helpers/principals.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {provisionMembership} from '../../dist/scripts/provision-identity.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_phase2a_synthetic')throw Error('Use the dedicated synthetic intake test database');
for(const key of ['DATABASE_URL','MIGRATION_DATABASE_URL']){
  const dbUrl=new URL(process.env[key]);
  if(dbUrl.hostname!=='127.0.0.1'||dbUrl.pathname!=='/roof_phase2a_test')throw Error('First lead browser verification requires the local test database');
}
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const db=await setupDatabase(),issuer=await testIssuer(),origin='http://127.0.0.1:8891';
let browser,app;
try{
  const subject='test-user-a',grants=['scope:read','customers:read','customers:create','properties:read','properties:create','jobs:read','leads:read','leads:create','leads:update'];
  const member=await provisionMembership(db.owner,{issuer:issuer.url,subject,tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,
    branchIds:[branchAId],grants,operator:'fixture',reason:'Test first call from an empty sales desk'});
  const ctx={...tenantAWriter,subject:member.id,grants};
  const identity=await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,
    ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
  app=createApp({pool:db.pool,identity});await registerWeb(app,path.resolve('../../dist'));await app.listen({host:'127.0.0.1',port:8891});
  issuer.control.subject=subject;
  for(const table of ['customer','property','job'])assert.equal(await countScopedRows(db.pool,table,ctx),0);
  browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
  const page=await browser.newPage({timezoneId:'America/Chicago'}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));page.setDefaultTimeout(12000);
  const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
  const label=name=>page.getByLabel(name,{exact:true});
  await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
  const openLeads=()=>button('Leads',page.getByRole('navigation',{name:'Main navigation'})).click();
  await openLeads();await page.getByRole('heading',{name:'No leads yet'}).waitFor();
  await button('New lead').click();
  const title='A caller reports a leak near a chimney';
  await label('Lead title').fill(title);await label('Lead source').fill('Phone');
  await label('Lead owner').selectOption(member.id);
  await button('Add customer for this lead').click();
  await label('Customer name').fill('Synthetic first caller');await button('Save customer').click();
  await button('Add property for this lead').waitFor();
  const customerId=await label('Customer').inputValue();assert.ok(customerId);
  assert.equal(await label('Lead title').inputValue(),title);
  await button('Add property for this lead').click();
  await label('Street address').fill('19 Roof Lane');await label('City').fill('Austin');await label('ZIP code').fill('78701');
  await button('Save property').click();
  await label('Lead title').waitFor();
  const property=label('Property');await property.locator('option').filter({hasText:'19 Roof Lane'}).waitFor({state:'attached'});
  assert.ok(await property.inputValue());
  assert.equal(await label('Customer').inputValue(),customerId);
  assert.equal(await label('Lead title').inputValue(),title);assert.equal(await label('Lead source').inputValue(),'Phone');
  assert.equal(await label('Lead owner').inputValue(),member.id);
  await button('Save lead').click();await page.getByText(title,{exact:true}).waitFor();
  await page.reload();await openLeads();await page.getByText(title,{exact:true}).waitFor();
  await button('Open lead').click();assert.equal(await label('Lead title').inputValue(),title);
  assert.equal(await countScopedRows(db.pool,'customer',ctx),1);assert.equal(await countScopedRows(db.pool,'property',ctx),1);
  assert.equal(await countScopedRows(db.pool,'job',ctx),0);
  assert.deepEqual(errors,[]);
  console.log('Signed-in Chromium captured the first customer, property, and lead from a blank company, preserved the inquiry while entering both records, reopened it after reload, and verified zero jobs.');
}finally{
  await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();
}
