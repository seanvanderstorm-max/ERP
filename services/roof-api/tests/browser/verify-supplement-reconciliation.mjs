import assert from 'node:assert/strict';
import path from 'node:path';
import {build} from 'esbuild';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {tenantAWriter,branchAId} from '../../dist/tests/helpers/principals.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {createApp} from '../../dist/src/http/app.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {provisionMembership,operatingGrants} from '../../dist/scripts/provision-identity.js';
import {createRecord} from '../../dist/src/commands/receipt.js';
import {claimCommand} from '../../dist/src/claims/service.js';
import {supplementCommand} from '../../dist/src/supplements/service.js';
if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_p7al_synthetic')throw Error('Explicit synthetic browser fixture required.');
const root=path.resolve('../..'),origin='http://127.0.0.1:8844';
const bundle=await build({absWorkingDir:root,bundle:true,write:false,format:'esm',platform:'browser',jsx:'automatic',loader:{'.css':'empty'},stdin:{contents:"import React from 'react';import{createRoot}from'react-dom/client';import Workspace from './src/ProtectedWorkspace.jsx';createRoot(document.getElementById('root')).render(<Workspace/>);",resolveDir:root,loader:'jsx'}});
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const db=await setupDatabase(),issuer=await testIssuer();
let app,browser;
try {
  const grants=[...operatingGrants],members=[];
  for(const subject of ['test-user-a','test-reviewer']){
    members.push(await provisionMembership(db.owner,{issuer:issuer.url,subject,tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId],grants,operator:'reconciliation-browser',reason:'Synthetic evidence review'}));
  }
  const ctx={...tenantAWriter,subject:members[0].id,branchIds:[branchAId],grants};
  async function create(kind,payload){return (await createRecord(db.pool,ctx,{kind,key:'p7al-'+kind,payload})).result.record;}
  const customer=await create('customers',{displayName:'Synthetic customer'});
  const property=await create('properties',{customerId:customer.id,addressLine1:'1 Test Way',city:'Austin',stateCode:'TX',postalCode:'78701'});
  const job=await create('jobs',{customerId:customer.id,propertyId:property.id,branchId:branchAId,number:'P7AL',name:'Synthetic reconciliation job'});
  const claim=(await claimCommand(db.pool,ctx,'create',{jobId:job.id,jobRevision:job.revision,data:{carrier:'Synthetic carrier',claimReference:'P7AL',lossDate:'2026-11-01',adjusterName:'',adjusterContact:'',status:'reported',notes:''}},'p7al-claim')).result.record;
  const supp=(await supplementCommand(db.pool,ctx,'create',{claimId:claim.id,claimRevision:claim.revision,data:{title:'Additional work',reference:'SUP-1',description:'Synthetic scope',requestedCents:'400000',responseCents:'250000',status:'response_received',observedDate:'2026-11-01',notes:''}},'p7al-supp')).result.record;
  const identity=await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
  app=createApp({pool:db.pool,identity});
  app.get('/workspace',async(_,reply)=>reply.type('text/html').send('<div id="root"></div><script type="module" src="/fixture.js"></script>'));
  app.get('/fixture.js',async(_,reply)=>reply.type('text/javascript').send(bundle.outputFiles[0].contents));
  await app.listen({host:'127.0.0.1',port:8844});
  browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
  const errors=[],route='/v1/supplements/'+supp.id+'/contract-reconciliation';
  async function signIn(subject){
    issuer.control.subject=subject;
    const page=await browser.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin+'/workspace');
    await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
    await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Insurance claims',exact:true}).click();
    const jobs=page.getByLabel('Claim job');
    await jobs.locator('option[value="'+job.id+'"]').waitFor({state:'attached'});
    if(await jobs.inputValue()!==job.id)await jobs.selectOption(job.id);
    await page.getByRole('button',{name:'Open claim',exact:true}).click();
    await page.getByRole('button',{name:'Open supplements in Contracts',exact:true}).click();
    await page.getByRole('button',{name:'Open supplement',exact:true}).click();
    return page;
  }
  // Interactive assertions are scoped to the reconciliation region.
  const writer=await signIn('test-user-a');
  const initial=await writer.request.get(origin+route);
  assert.equal(initial.status(),200);const state=await initial.json();assert.equal(state.basis.contract,null);
  const grantCheck=await writer.request.post(origin+route,{data:{action:'prepare',expectedRevision:0,basisSha256:state.basisSha256,disposition:'needs_contract_evidence',notes:'Synthetic evidence inquiry',customerEvidence:null},headers:{'idempotency-key':'csrf-probe'}});
  assert.equal(grantCheck.status(),403);
  const region=page=>page.getByRole('region',{name:'Supplement and contract review'});
  const first=region(writer);
  await first.getByRole('button',{name:'Open contract review'}).click();
  await first.getByLabel('Reconciliation disposition').selectOption('needs_contract_evidence');
  await first.getByLabel('Preparation notes').fill('Ask the customer for the change reference.');
  async function save(page,button){
    const [response]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===route&&r.request().method()==='POST'),button.click()]);
    assert.ok(response.ok(),await response.text());
  }
  await save(writer,first.getByRole('button',{name:'Save preparation',exact:true}));
  const reviewer=await signIn('test-reviewer'),second=region(reviewer);
  await second.getByRole('button',{name:'Open contract review'}).click();
  await second.getByLabel('Review decision').selectOption('confirm');
  await second.getByLabel('Reviewer notes').fill('Agreed that the customer evidence is outstanding.');
  await save(reviewer,second.getByRole('button',{name:'Save review decision',exact:true}));
  const current=await (await reviewer.request.get(origin+route)).json();
  assert.equal(current.revision,2);assert.equal(current.latest.decision,'confirm');
  await second.getByRole('button',{name:'View review history'}).click();
  await second.getByText('Ask the customer for the change reference.',{exact:false}).first().waitFor();
  assert.deepEqual(errors,[]);
  console.log('Real OIDC/Chromium passed missing handoff, prepare, second-user confirmation, retained history, and CSRF protection.');
} finally {await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();}
