import assert from 'node:assert/strict';
import path from 'node:path';
import {build} from 'esbuild';
import {certificateFixture} from '../../dist/tests/helpers/certification-fixture.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {createApp} from '../../dist/src/http/app.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {provisionMembership,operatingGrants} from '../../dist/scripts/provision-identity.js';

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_p7bb_synthetic')throw Error('Explicit marked certification browser opt-in required');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const origin='http://127.0.0.1:8854',root=path.resolve('../..');
const bundle=await build({absWorkingDir:root,bundle:true,write:false,format:'esm',platform:'browser',jsx:'automatic',loader:{'.css':'empty'},
 stdin:{contents:"import React from 'react';import {createRoot} from 'react-dom/client';import Workspace from './src/ProtectedWorkspace.jsx';createRoot(document.getElementById('root')).render(<Workspace/>);",resolveDir:root,loader:'jsx'}});
const f=await certificateFixture(),b=f.f,issuer=await testIssuer();
let app,browser;
try{
 const basis=await b.prepareBilling(),invoice=(await b.createBilling('invoice',b.invoiceData(basis,'CERT-BROWSER','3500','250'))).result.record;
 const accepted=await b.acceptBilling(invoice.id);
 const credit=(await b.createBilling('credit',b.creditData(basis,invoice,accepted.result.versionId,'500','25'))).result.record;await b.acceptBilling(credit.id);
 const grants=[...new Set([...operatingGrants,...['read','write','submit','review'].map(g=>'commercial-schedules:'+g)])];
 for(const subject of ['test-user-a','test-reviewer']){
  await provisionMembership(f.db.owner,{issuer:issuer.url,subject,tenantId:b.writer.tenantId,entityId:b.writer.entityId,branchIds:b.writer.branchIds,grants,operator:'certificate-browser',reason:'Synthetic certification and reconciliation test'});
 }
 const identity=await createIdentityService(f.db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
 app=createApp({pool:f.db.pool,identity,contracts:b.contractOptions,deliveries:b.options});
 app.get('/workspace',async(_r,reply)=>reply.type('text/html').send('<div id="root"></div><script type="module" src="/test-ui.js"></script>'));
 app.get('/test-ui.js',async(_r,reply)=>reply.type('text/javascript').send(bundle.outputFiles[0].contents));
 await app.listen({host:'127.0.0.1',port:8854});
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const errors=[];
 const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
 async function open(page){
  await button(page.getByRole('navigation',{name:'Main navigation'}),'Contracts').click();
  await button(page,'Open contract').click();await button(page,'Open schedule of values').click();
  const panel=page.getByRole('region',{name:'Progress certificates',exact:true});
  await button(panel,'Open progress certificates').click();try{await panel.getByRole('combobox',{name:/Accepted application/i}).selectOption(String(f.accepted.revision));}catch(e){console.error('Certificate panel:',await panel.innerText());throw e;}
  return panel;
 }
 async function signed(subject){
  issuer.control.subject=subject;const page=await browser.newPage();page.setDefaultTimeout(12000);page.on('pageerror',e=>{errors.push(e.message);console.error('Browser error',e.message);});page.on('response',async r=>{if(r.status()>=400&&r.url().includes('progress-certificates'))console.error('Certificate HTTP',r.status(),(await r.text()).slice(0,500));});
  await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
  return {page,panel:await open(page)};
 }
 async function submit(panel,name){
  try{await panel.getByRole('textbox',{name:/Certification notes/}).fill('Checked retained certification evidence');}catch(e){console.error('Before '+name+':',await panel.innerText());throw e;}
  await button(panel,name).click();
 }
 const a=await signed('test-user-a');
 await a.panel.getByLabel('Certified amount (USD)').fill('40.00');await a.panel.getByLabel('External certifier').fill('Synthetic architect');
 await a.panel.getByLabel('Certificate evidence reference').fill('CERT-UI-1');
 await submit(a.panel,'Save certificate draft');await submit(a.panel,'Submit saved certificate');
 await a.panel.getByText('Latest certificate · in_review',{exact:false}).waitFor();
 const r=await signed('test-reviewer');await submit(r.panel,'Accept certificate');await r.panel.getByText('Accepted certificate · $40.00',{exact:false}).waitFor();
 await a.page.reload();a.panel=await open(a.page);
 await button(a.panel,'Adjust certificate').click();await a.panel.getByLabel('Certified amount (USD)').fill('46.00');
 await a.panel.getByLabel('Reason for adjustment').fill('Architect revised the accepted valuation');await a.panel.getByLabel('Certificate evidence reference').fill('CERT-UI-2');
 await submit(a.panel,'Save certificate adjustment');await submit(a.panel,'Submit saved certificate');
 await a.panel.getByText('Latest certificate · in_review',{exact:false}).waitFor();
 await r.page.reload();r.panel=await open(r.page);
 await submit(r.panel,'Accept certificate');await r.panel.getByText('Accepted certificate · $46.00',{exact:false}).waitFor();
 await button(r.panel,'Reconcile certificate billing').click();const recon=r.panel.getByRole('region',{name:'Certificate billing reconciliation'});
 await recon.getByLabel('Billing link reason').fill('Relates to the certified roof work');await button(recon,'Link invoice CERT-BROWSER').click();
 await recon.getByText('Linked to this certificate',{exact:false}).waitFor();
 await recon.getByText('Certified amount awaiting billing',{exact:true}).locator('..').getByText('$16.00',{exact:true}).waitFor();
 const response=await r.page.request.get(origin+f.path+'/billing');assert.equal(response.status(),200);
 const out=await response.json();assert.deepEqual([out.certifiedCents,out.netBilledCents,out.outstandingCents],['4600','3000','1600']);
 assert.deepEqual(errors,[]);
 console.log('Signed-in Chromium: two-person certificate, adjustment and invoice less credit reconciliation verified.');
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await f.close();}
