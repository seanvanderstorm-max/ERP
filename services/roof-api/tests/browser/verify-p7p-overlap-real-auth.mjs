import assert from 'node:assert/strict';
import path from 'node:path';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {databaseEnvironment} from '../../dist/src/config.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {tenantAWriter,branchAId} from '../../dist/tests/helpers/principals.js';
import {createApp} from '../../dist/src/http/app.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {provisionMembership,operatingGrants} from '../../dist/scripts/provision-identity.js';
import {bulkImportMapped} from '../../dist/src/bulk-import/service.js';
import {withScope} from '../../dist/src/db/scope.js';

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_p7p_synthetic'||databaseEnvironment().testName!=='roof_phase2a_test')throw Error('Explicit isolated P7P test database required');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const root=path.resolve('../..'),origin='http://127.0.0.1:8820',db=await setupDatabase(),issuer=await testIssuer();let app,browser;
try{
 const m=await provisionMembership(db.owner,{issuer:issuer.url,subject:'test-user-a',tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId],grants:[...operatingGrants],operator:'synthetic-p7p-browser',reason:'Isolated overlap review verification'});
 const ctx={...tenantAWriter,subject:m.id,branchIds:[branchAId],grants:[...operatingGrants]},fileSha256='a'.repeat(64);
 const created=await bulkImportMapped(db.pool,ctx,{kind:'customers',fileSha256,chunkIndex:0,rows:[{sourceId:' 001 ',record:{displayName:'P7P synthetic customer'}}]});
 const crosswalk={format:'roofus-source-crosswalk-v1',kind:'customers',fileSha256,tenantId:ctx.tenantId,entityId:ctx.entityId,mappings:created.mappings};
 app=createApp({pool:db.pool,identity:await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'})});
 await registerWeb(app,path.join(root,'dist'));await app.listen({host:'127.0.0.1',port:8820});
 browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],requests=[];page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().startsWith(origin+'/v1/'))requests.push({url:r.url(),body:r.postData()??''});});
 await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();await page.getByRole('heading',{name:'Your workspace',exact:true}).waitFor();
 await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Import & export',exact:true}).click();
 const panel=page.getByRole('region',{name:'Check for IDs in prior imports'});
 await panel.getByLabel('Choose candidate CSV for prior import check').setInputFiles({name:'candidate.csv',mimeType:'text/csv',buffer:Buffer.from('sourceId,name\r\n 001 ,P7P private value\r\n 999 ,P7P private value\r\n')});
 await panel.getByLabel('Choose prior crosswalks for prior import check').setInputFiles({name:'crosswalk.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(crosswalk))});
 await panel.getByLabel('Original record ID column for prior import check').selectOption({label:'sourceId'});
 assert.equal(await panel.getByRole('button',{name:'Check selected imports'}).isDisabled(),true);
 await panel.getByRole('checkbox',{name:'I intend to compare IDs from the same source account.'}).check();await panel.getByRole('button',{name:'Check selected imports'}).click();
 await panel.getByText('Checked 2 rows:',{exact:false}).waitFor();await panel.getByText(created.mappings[0].destinationId,{exact:true}).waitFor();
 assert.equal(requests.some(r=>r.body.includes('P7P private value')||r.body.includes(' 001 ')||r.body.includes(' 999 ')),false);assert.equal(requests.some(r=>r.url.includes('/v1/bulk/import')),false);
 const count=await withScope(db.owner,tenantAWriter,async c=>(await c.query('SELECT count(*)::int AS n FROM roof_ops.customer WHERE tenant_id=$1 AND entity_id=$2',[ctx.tenantId,ctx.entityId])).rows[0].n);assert.equal(count,1);assert.deepEqual(errors,[]);
 console.log('PASS signed-in scoped overlap check keeps files local and creates no records');
}finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await issuer.close();await db.close();}
