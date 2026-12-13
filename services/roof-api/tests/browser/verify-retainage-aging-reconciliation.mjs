import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {disbursementFixture} from '../../dist/tests/helpers/disbursement-fixture.js';
import {contractFixture,acceptance,newJob} from '../../dist/tests/helpers/contract-fixture.js';
import {contractCommand} from '../../dist/src/contracts/service.js';
import {getSchedule,saveSchedule} from '../../dist/src/commercial/schedule.js';
import {getProgress,saveProgress} from '../../dist/src/commercial/progress.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {createApp} from '../../dist/src/http/app.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {provisionMembership,operatingGrants} from '../../dist/scripts/provision-identity.js';

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_p7ay_synthetic')throw Error('Explicit synthetic report browser opt-in required');
process.env.ROOF_SHADOW_POSTING='synthetic_only';
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const db=await setupDatabase(),issuer=await testIssuer(),origin='http://127.0.0.1:8846';
let app,browser;
try {
  const f=await disbursementFixture(db,true,{rateBps:1100,agreementReference:'AGING-SUB'});
  const k=await contractFixture(db,f),original=(await k.record()).result.record;
  await contractCommand(db.pool,k.reviewer,'accept',acceptance(original),'aging-web-contract-accept',original.id,1,k.contractOptions);
  const converted=(await contractCommand(db.pool,k.ctx,'convert',{...newJob(),method:'link',jobId:f.job.id,jobRevision:f.job.revision,
    jobNumber:null,jobName:null},'aging-web-job-link',original.id,2,k.contractOptions)).result;
  assert.equal(converted.record.jobId,f.job.id);
  const grants=[...new Set([...operatingGrants,...['read','write','submit','review'].map(v=>'commercial-schedules:'+v)])];
  async function member(subject){
    const m=await provisionMembership(db.owner,{issuer:issuer.url,subject,tenantId:f.writer.tenantId,entityId:f.writer.entityId,
      branchIds:[...f.writer.branchIds],grants,operator:'aging-browser',reason:'Synthetic retainage comparison'});
    return {...f.writer,subject:m.id,grants};
  }
  const writer=await member('test-user-a'),reviewer=await member('test-reviewer');
  const today=new Date().toISOString().slice(0,10),ago=n=>new Date(Date.parse(today)-n*86400000).toISOString().slice(0,10);
  async function run(get,save,action,data={}) {
    const actor=action==='accept'?reviewer:writer, state=await get(db.pool,actor,original.id);
    return save(db.pool,actor,original.id,{action,expectedRevision:state.revision,expectedSha256:state.latest?.sha256??null,
      basisSha256:state.basisSha256,notes:'Documented and independently reviewed synthetic evidence',...data},randomUUID());
  }
  const base=await getSchedule(db.pool,writer,original.id);
  await run(getSchedule,saveSchedule,'prepare',{throughDate:ago(60),contractAmountBasis:'net_sales',
    lines:[{key:'01',description:'Roofing',scheduledCents:base.basis.netSalesCents}]});
  await run(getSchedule,saveSchedule,'submit');await run(getSchedule,saveSchedule,'accept');
  await run(getProgress,saveProgress,'prepare',{throughDate:ago(46),lines:[{key:'01',currentCents:'4500'}],retainageRates:{installedBps:1000,storedBps:1000}});
  await run(getProgress,saveProgress,'submit');await run(getProgress,saveProgress,'accept');
  const identity=await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,
    ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
  app=createApp({pool:db.pool,identity});await registerWeb(app,path.resolve('../../dist'));await app.listen({host:'127.0.0.1',port:8846});
  browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
  issuer.control.subject='test-user-a';
  const page=await browser.newPage({viewport:{width:1440,height:960}}),errors=[];
  page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs'}).click();
  const navigation=page.getByRole('navigation',{name:'Main navigation'});
  await navigation.getByRole('button',{name:'Supplier payments',exact:true}).click();
  async function inspectAging(title,expectedCents) {
    await page.getByText(title,{exact:true}).click();
    const route=page.waitForResponse(response=>new URL(response.url()).pathname.endsWith('/retainage-aging'));
    await page.getByRole('button',{name:'Run aging report'}).click();
    const response=await route,payload=await response.json();assert.equal(response.status(),200,JSON.stringify(payload));
    assert.equal(payload.totalHeldCents,expectedCents);
    const heading=page.getByRole('heading',{name:/Retainage held through/});
    await heading.waitFor();assert.ok((await heading.innerText()).includes('$'+(Number(expectedCents)/100).toFixed(2)));
  }
  await inspectAging('Subcontractor retainage aging','545');
  await navigation.getByRole('button',{name:'Contracts',exact:true}).click();
  await page.getByRole('button',{name:'Open contract',exact:true}).first().click();
  await page.getByRole('button',{name:'Open schedule of values',exact:true}).click();
  await inspectAging('Customer retainage aging','450');
  await page.getByRole('button',{name:'Open job retainage reconciliation'}).click();
  async function download(label) {
    const pending=page.waitForEvent('download');await page.getByRole('button',{name:label}).click();
    return readFile(await (await pending).path(),'utf8');
  }
  const pack=JSON.parse(await download('Download evidence JSON'));
  assert.equal(pack.jobId,f.job.id);assert.equal(pack.contractId,original.id);
  assert.equal(pack.customer.totalHeldCents,'450');assert.equal(pack.subcontractor.totalHeldCents,'545');
  const csv=await download('Download aging detail CSV');
  for(const term of [pack.sha256,'Customer receivable','Subcontractor payable','4.50','5.45'])assert.ok(csv.includes(term),term);
  assert.deepEqual(errors,[]);
  console.log('Signed-in Chromium verified both cutoff reports and downloaded matching CSV and JSON reconciliation for one converted job.');
} finally {await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();}
