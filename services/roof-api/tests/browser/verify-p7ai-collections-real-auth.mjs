// Isolated synthetic-only end-to-end check. The real workspace component and
// OIDC/CSRF/backend and production application assembly are used.
import assert from 'node:assert/strict';
import path from 'node:path';
import {build} from 'esbuild';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {databaseEnvironment} from '../../dist/src/config.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {tenantAWriter,branchAId} from '../../dist/tests/helpers/principals.js';
import {provisionMembership,operatingGrants,optionalOperatingGrants} from '../../dist/scripts/provision-identity.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {createApp} from '../../dist/src/http/app.js';
import {collectionObservationCommand} from '../../dist/src/claim-collections/service.js';
import {claimCommand} from '../../dist/src/claims/service.js';
import {createRecord} from '../../dist/src/commands/receipt.js';
import {withScope} from '../../dist/src/db/scope.js';

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_p7ai_synthetic'||databaseEnvironment().testName!=='roof_phase2a_test')throw Error('Explicit isolated P7AI browser opt-in required');
const root=path.resolve('../..'),origin='http://127.0.0.1:8841';
const built=await build({absWorkingDir:root,bundle:true,write:false,format:'esm',platform:'browser',jsx:'automatic',loader:{'.css':'empty'},stdin:{contents:"import React from 'react';import{createRoot}from'react-dom/client';import Workspace from './src/ProtectedWorkspace.jsx';createRoot(document.getElementById('root')).render(<Workspace/>);",resolveDir:root,loader:'jsx'}});
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const db=await setupDatabase(),issuer=await testIssuer();let app,browser;
try{
 const grants=[...operatingGrants,...optionalOperatingGrants],member=await provisionMembership(db.owner,{issuer:issuer.url,subject:'test-user-a',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId],grants,operator:'synthetic-p7ai-browser',reason:'Isolated collection retry verification'});
 const ctx={...tenantAWriter,subject:member.id,branchIds:[branchAId],grants};
 const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'p7ai-customer',payload:{displayName:'Synthetic customer'}})).result.record;
 const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'p7ai-property',payload:{customerId:customer.id,addressLine1:'1 Test',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const job=(await createRecord(db.pool,ctx,{kind:'jobs',key:'p7ai-job',payload:{customerId:customer.id,propertyId:property.id,branchId:branchAId,number:'P7AI',name:'Synthetic job'}})).result.record;
 const claim=(await claimCommand(db.pool,ctx,'create',{jobId:job.id,jobRevision:job.revision,data:{carrier:'Synthetic carrier',claimReference:'P7AI-CLAIM',lossDate:'2026-01-01',adjusterName:'',adjusterContact:'',status:'reported',notes:''}},'p7ai-claim')).result.record;
 const data={title:'Synthetic hold',category:'held_funds',status:'waiting',partyRole:'mortgagee',partyName:'Synthetic lender',amountCents:'3000000',fundsStage:'check_reported_received',observedDate:'2026-01-01',followUpDate:'2027-01-01',notes:'Original note'};
 const seeded=(await collectionObservationCommand(db.pool,ctx,'create',{claimId:claim.id,claimRevision:claim.revision,data},'p7ai-seed')).result.record;
 const identity=await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
 app=createApp({pool:db.pool,identity});
 app.get('/workspace',async(_req,reply)=>reply.type('text/html').send('<div id="root"></div><script type="module" src="/fixture.js"></script>'));
 app.get('/fixture.js',async(_req,reply)=>reply.type('text/javascript').send(built.outputFiles[0].contents));
 await app.listen({host:'127.0.0.1',port:8841});
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const page=await browser.newPage(),errors=[],keys=[],createKeys=[];page.setDefaultTimeout(25000);page.on('pageerror',e=>errors.push(e.message));let sessionFailure=0,dropNext=false;
 await page.route('**/auth/session',async route=>{if(sessionFailure){const status=sessionFailure;sessionFailure=0;return route.fulfill({status,json:{error:status===401?'UNAUTHENTICATED':'FORBIDDEN',message:'Synthetic scope change'}});}return route.continue();});
 await page.route('**/v1/claim-collection-observations/*',async route=>{if(dropNext&&route.request().method()==='PATCH'){dropNext=false;return route.abort('connectionfailed');}return route.continue();});
 page.on('response',response=>{const req=response.request(),pathname=new URL(req.url()).pathname;if(req.method()==='PATCH'&&pathname===`/v1/claim-collection-observations/${seeded.id}`){keys.push(req.headers()['idempotency-key']);if(keys.length===1&&response.status()===200)sessionFailure=403;}if(req.method()==='POST'&&pathname==='/v1/claim-collection-observations'){createKeys.push(req.headers()['idempotency-key']);if(createKeys.length===1&&response.status()===201)sessionFailure=401;}});
 await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();
 await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Insurance claims',exact:true}).click();
 async function openClaim(){await page.getByRole('button',{name:'Open claim',exact:true}).click();const region=page.getByRole('region',{name:'Reported collection observations'});await region.getByRole('button',{name:'Open observation'}).first().waitFor();return region;}
 let panel=await openClaim();
 const [download]=await Promise.all([
  page.waitForEvent('download'),
  panel.getByRole('button',{name:'Download claim observations',exact:true}).click()
 ]);
 const stream=await download.createReadStream(),chunks=[];
 for await(const chunk of stream)chunks.push(chunk);
 const exported=Buffer.concat(chunks).toString('utf8').trimEnd().split('\n').map(line=>JSON.parse(line));
 assert.equal(exported[0].claimId,claim.id);
 assert.deepEqual(exported.filter(row=>row.type==='observation').map(row=>row.id),[seeded.id]);
 assert.deepEqual(exported.filter(row=>row.type==='version').map(row=>row.recordId),[seeded.id]);
 assert.equal(await download.failure(),null);
 console.log('Passed scoped claim export download through real OIDC, browser, API and PostgreSQL.');
 await panel.getByRole('button',{name:'Open observation'}).click();await panel.getByRole('button',{name:'Edit observation'}).click();
 await page.getByLabel('Collection notes').fill('Updated note');
 // Exercise the real parent and backend with two clicks in the same browser
 // turn; React has not yet rendered a disabled button between these events.
 await page.getByRole('button',{name:'Save observation',exact:true}).evaluate(button=>{button.click();button.click();});
 await page.getByRole('button',{name:'Open claim',exact:true}).waitFor();panel=await openClaim();await panel.getByText('A prior save may have completed.',{exact:false}).waitFor();
 const stored=await page.evaluate(()=>JSON.stringify(Object.entries(sessionStorage)));for(const secret of ['Updated note','3000000',ctx.subject,claim.id])assert.equal(stored.includes(secret),false,'retry marker must not store business payload or raw identity');
 await panel.getByLabel('I have inspected the current observations.').check();await panel.getByRole('button',{name:'Retry prior observation save'}).click();
 const markerBeforeConflict=await page.evaluate(()=>Object.entries(sessionStorage).filter(([key])=>key.startsWith('roofus:collection-pending:')));
 assert.equal(markerBeforeConflict.length,1,'an unresolved save must have one retained marker before retry');
 await page.getByLabel('Collection notes').fill('Different payload');
 const conflictResponse=page.waitForResponse(response=>response.request().method()==='PATCH'&&new URL(response.url()).pathname===`/v1/claim-collection-observations/${seeded.id}`&&response.status()===409);
 await page.getByRole('button',{name:'Save observation',exact:true}).click();await conflictResponse;
 await page.getByText('The saved request conflicts with current information.',{exact:false}).waitFor();
 assert.deepEqual(await page.evaluate(()=>Object.entries(sessionStorage).filter(([key])=>key.startsWith('roofus:collection-pending:'))),markerBeforeConflict,'a 409 must not discard or replace the unresolved marker');
 const patchesBeforeReload=keys.length;
 await page.getByRole('button',{name:'Reload current details',exact:true}).click();
 await page.getByText('Current details were reloaded. The unresolved save warning remains',{exact:false}).waitFor();
 await page.getByRole('region',{name:'Reloaded current details'}).getByText('Observation revision: 2',{exact:false}).waitFor();
 assert.equal(await page.getByRole('button',{name:/^(Save observation|Retry same observation save)$/}).isDisabled(),true,'a conflict must not silently create a new command');
 assert.equal(keys.length,patchesBeforeReload,'inspection must not issue another update');
 assert.deepEqual(await page.evaluate(()=>Object.entries(sessionStorage).filter(([key])=>key.startsWith('roofus:collection-pending:'))),markerBeforeConflict,'reloading must preserve the unresolved marker and its original key');
 await page.getByRole('button',{name:'Return to observations'}).click();panel=page.getByRole('region',{name:'Reported collection observations'});await panel.getByText('A prior save may have completed.',{exact:false}).waitFor();
 await panel.getByLabel('I have inspected the current observations.').check();await panel.getByRole('button',{name:'Retry prior observation save'}).click();
 await page.getByLabel('Collection notes').fill('Updated note');
 const replayResponse=page.waitForResponse(response=>response.request().method()==='PATCH'&&new URL(response.url()).pathname===`/v1/claim-collection-observations/${seeded.id}`&&response.status()===200);
 await page.getByRole('button',{name:'Save observation',exact:true}).click();await replayResponse;await page.getByRole('region',{name:'Reported collection observations'}).getByRole('button',{name:'Edit observation'}).waitFor();
 await page.waitForFunction(()=>!Object.keys(sessionStorage).some(key=>key.startsWith('roofus:collection-pending:')));
 assert.equal(keys.length,3);assert.equal(new Set(keys).size,1,'every retry must use the original idempotency key');
 const counts=await withScope(db.pool,ctx,async c=>({record:(await c.query('SELECT revision FROM roof_ops.claim_collection_observation WHERE id=$1',[seeded.id])).rows[0],versions:(await c.query('SELECT count(*)::int n FROM roof_ops.claim_collection_observation_version WHERE record_id=$1',[seeded.id])).rows[0].n}));
 assert.equal(counts.record.revision,2);assert.equal(counts.versions,2,'retry and conflict must not create another version');
 panel=page.getByRole('region',{name:'Reported collection observations'});await panel.getByRole('button',{name:'Edit observation'}).click();await page.getByLabel('Collection notes').fill('Not sent');dropNext=true;await page.getByRole('button',{name:'Save observation',exact:true}).click();await page.getByText('The save may have completed.',{exact:false}).waitFor();
 await page.getByRole('button',{name:'Return to observations'}).click();panel=page.getByRole('region',{name:'Reported collection observations'});await panel.getByText('A prior save may have completed.',{exact:false}).waitFor();
 await panel.getByLabel('I have inspected the current observations.').check();await panel.getByLabel('I understand clearing this warning',{exact:false}).check();await panel.getByRole('button',{name:'Clear unresolved save warning'}).click();
 await page.waitForFunction(()=>!Object.keys(sessionStorage).some(key=>key.startsWith('roofus:collection-pending:')));
 assert.equal((await withScope(db.pool,ctx,c=>c.query('SELECT revision FROM roof_ops.claim_collection_observation WHERE id=$1',[seeded.id]))).rows[0].revision,2);
 // A real second writer changes the record after the user opened the form.
 // The stale form must stop on the backend's revision conflict, preserve its
 // retry marker, and let the user inspect current details without another write.
 await panel.getByRole('button',{name:'Open observation'}).click();await panel.getByRole('button',{name:'Edit observation'}).click();
 await page.getByLabel('Collection notes').fill('Stale browser edit');
 await collectionObservationCommand(db.pool,ctx,'update',{data:{...data,notes:'Concurrent editor update'}},'p7ai-concurrent-edit',seeded.id,2);
 const staleResponse=page.waitForResponse(response=>response.request().method()==='PATCH'&&new URL(response.url()).pathname===`/v1/claim-collection-observations/${seeded.id}`&&response.status()===409);
 await page.getByRole('button',{name:'Save observation',exact:true}).click();await staleResponse;
 await page.getByText('The saved request conflicts with current information.',{exact:false}).waitFor();
 const staleMarker=await page.evaluate(()=>Object.entries(sessionStorage).filter(([key])=>key.startsWith('roofus:collection-pending:')));
 assert.equal(staleMarker.length,1,'a stale-revision conflict retains its marker');const patchesBeforeStaleReload=keys.length;
 await page.getByRole('button',{name:'Reload current details',exact:true}).click();
 await page.getByText('Current details were reloaded. The unresolved save warning remains',{exact:false}).waitFor();
 const refreshed=page.getByRole('region',{name:'Reloaded current details'});
 await refreshed.getByText('Observation revision: 3',{exact:false}).waitFor();await refreshed.getByText('Concurrent editor update',{exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:/^(Save observation|Retry same observation save)$/}).isDisabled(),true);
 assert.equal(keys.length,patchesBeforeStaleReload,'reloading a stale revision must not dispatch a write');
 assert.deepEqual(await page.evaluate(()=>Object.entries(sessionStorage).filter(([key])=>key.startsWith('roofus:collection-pending:'))),staleMarker);
 await page.getByRole('button',{name:'Return to observations'}).click();panel=page.getByRole('region',{name:'Reported collection observations'});
 await panel.getByText('A prior save may have completed.',{exact:false}).waitFor();
 await panel.getByLabel('I have inspected the current observations.').check();await panel.getByLabel('I understand clearing this warning',{exact:false}).check();await panel.getByRole('button',{name:'Clear unresolved save warning'}).click();
 await page.waitForFunction(()=>!Object.keys(sessionStorage).some(key=>key.startsWith('roofus:collection-pending:')));
 const staleCounts=await withScope(db.pool,ctx,async c=>({record:(await c.query('SELECT revision FROM roof_ops.claim_collection_observation WHERE id=$1',[seeded.id])).rows[0],versions:(await c.query('SELECT count(*)::int n FROM roof_ops.claim_collection_observation_version WHERE record_id=$1',[seeded.id])).rows[0].n}));
 assert.equal(staleCounts.record.revision,3);assert.equal(staleCounts.versions,3,'the stale edit and inspection must not create a retained version');
 await panel.getByRole('button',{name:'New collection observation'}).click();await page.getByLabel('Collection observation title').fill('Synthetic creation');await page.getByRole('button',{name:'Save observation',exact:true}).click();
 await page.getByRole('heading',{name:'Your session has ended'}).waitFor();await page.reload();await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Insurance claims',exact:true}).click();
 panel=await openClaim();await panel.getByText('A prior save may have completed.',{exact:false}).waitFor();await panel.getByLabel('I have inspected the current observations.').check();await panel.getByRole('button',{name:'Retry prior observation save'}).click();await page.getByLabel('Collection observation title').fill('Synthetic creation');
 const createReplay=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/v1/claim-collection-observations'&&response.status()===200);
 await page.getByRole('button',{name:'Save observation',exact:true}).click();await createReplay;await page.waitForFunction(()=>!Object.keys(sessionStorage).some(key=>key.startsWith('roofus:collection-pending:')));
 assert.equal(createKeys.length,2);assert.equal(new Set(createKeys).size,1,'create replay must use the original key');
 assert.equal((await withScope(db.pool,ctx,c=>c.query('SELECT count(*)::int n FROM roof_ops.claim_collection_observation WHERE claim_id=$1',[claim.id]))).rows[0].n,2,'create replay must not duplicate the observation');
 // A claim may change while a new observation form is open. Exercise the
 // actual backend's source revision conflict and the explicit workspace refresh.
 panel=page.getByRole('region',{name:'Reported collection observations'});await panel.getByRole('button',{name:'Back to observations'}).click();
 await panel.getByRole('button',{name:'New collection observation'}).click();await page.getByLabel('Collection observation title').fill('Stale claim creation');
 await claimCommand(db.pool,ctx,'update',{data:{...claim.data,notes:'Concurrent claim update'}},'p7ai-concurrent-claim',claim.id,claim.revision);
 const claimConflict=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/v1/claim-collection-observations'&&response.status()===409);
 await page.getByRole('button',{name:'Save observation',exact:true}).click();await claimConflict;
 await page.getByText('The saved request conflicts with current information.',{exact:false}).waitFor();
 const staleClaimMarker=await page.evaluate(()=>Object.entries(sessionStorage).filter(([key])=>key.startsWith('roofus:collection-pending:')));
 assert.equal(staleClaimMarker.length,1,'a stale-claim create conflict retains its marker');const postsBeforeReload=createKeys.length;
 await page.getByRole('button',{name:'Reload current details',exact:true}).click();
 await page.getByText('Current details were reloaded. The unresolved save warning remains',{exact:false}).waitFor();
 await page.getByRole('region',{name:'Reloaded current details'}).getByText('Current claim revision: 2',{exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:/^(Save observation|Retry same observation save)$/}).isDisabled(),true);
 assert.equal(createKeys.length,postsBeforeReload,'inspecting a stale claim must not dispatch another create');
 assert.deepEqual(await page.evaluate(()=>Object.entries(sessionStorage).filter(([key])=>key.startsWith('roofus:collection-pending:'))),staleClaimMarker);
 await page.getByText('The claim changed. Use Refresh claims above',{exact:false}).waitFor();
 await page.getByRole('button',{name:'Refresh claims',exact:true}).click();panel=page.getByRole('region',{name:'Reported collection observations'});
 await panel.getByText('A prior save may have completed.',{exact:false}).waitFor();
 assert.deepEqual(await page.evaluate(()=>Object.entries(sessionStorage).filter(([key])=>key.startsWith('roofus:collection-pending:'))),staleClaimMarker,'refreshing claims must preserve the exact original marker');
 assert.equal((await withScope(db.pool,ctx,c=>c.query('SELECT count(*)::int n FROM roof_ops.claim_collection_observation WHERE claim_id=$1',[claim.id]))).rows[0].n,2,'a stale claim and refresh must not create a duplicate');
 await panel.getByLabel('I have inspected the current observations.').check();await panel.getByLabel('I understand clearing this warning',{exact:false}).check();await panel.getByRole('button',{name:'Clear unresolved save warning'}).click();
 await page.waitForFunction(()=>!Object.keys(sessionStorage).some(key=>key.startsWith('roofus:collection-pending:')));
 assert.deepEqual(errors,[]);console.log('PASS real OIDC/backend retries, changed-payload, stale-observation and stale-claim conflicts, marker-preserving refresh and explicit clear');
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();}
