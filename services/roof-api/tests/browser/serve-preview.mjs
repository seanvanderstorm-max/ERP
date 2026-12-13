import path from 'node:path';
import fs from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {Pool} from 'pg';
import {databaseEnvironment} from '../../dist/src/config.js';
import {migrate} from '../../dist/src/db/migrate.js';
import {seedDevelopment} from '../../dist/scripts/seed-development.js';
import {provisionMembership,operatingGrants} from '../../dist/scripts/provision-identity.js';
import {syntheticDeliveryAdapter} from '../../dist/tests/helpers/delivery-adapter.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {tenantAId,entityAId,branchAId,branchA2Id} from '../../dist/tests/helpers/principals.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {createApp} from '../../dist/src/http/app.js';
import {processingWorkerGrants,startProcessingWorker} from '../../dist/src/takeoffs/processing.js';
import {registerWeb} from '../../dist/src/http/web.js';

// Test-only local preview. Preserve existing synthetic records; never reset fixtures here.
if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_phase1d_synthetic')throw Error('Explicit synthetic preview opt-in required');
const cfg=databaseEnvironment(),url=new URL(cfg.databaseUrl);
if(!cfg.testDatabase||url.hostname!=='127.0.0.1'||url.port!==(process.env.ROOF_LOCAL_TEST_PORT??'55439'))throw Error('Marked explicitly configured loopback synthetic database required');
const owner=new Pool({connectionString:cfg.migrationUrl}),pool=new Pool({connectionString:cfg.databaseUrl});
let issuer,app,worker;
try{
  const marker=(await owner.query("SELECT shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()")).rows[0];
  if(marker?.marker!=='roof_phase1a_synthetic')throw Error('Synthetic database marker missing');
  await migrate(owner);await seedDevelopment(owner);
  issuer=await testIssuer({interactiveLogin:true});
  await provisionMembership(owner,{issuer:issuer.url,subject:'test-user-a',tenantId:tenantAId,entityId:entityAId,branchIds:[branchAId,branchA2Id],grants:[...operatingGrants],operator:'synthetic-preview-operator',reason:'User-requested local admin/admin preview sign-in'});
  const workerMember=await provisionMembership(owner,{issuer:issuer.url,subject:'preview-takeoff-worker',tenantId:tenantAId,entityId:entityAId,branchIds:[branchAId],grants:[...processingWorkerGrants],operator:'synthetic-preview-operator',reason:'Explicit local synthetic processing worker'});
  const identity=await createIdentityService(pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:'http://127.0.0.1:8787',ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
  const keyFile='.local/delivery-adapter-key.json';let adapterKey;try{adapterKey=JSON.parse(await fs.readFile(keyFile,'utf8')).key;}catch(e){if(e.code!=='ENOENT')throw e;adapterKey=randomBytes(32).toString('hex');await fs.writeFile(keyFile,JSON.stringify({key:adapterKey}),{flag:'wx'});}if(!/^[a-f0-9]{64}$/.test(adapterKey))throw Error('Invalid local delivery key');
  process.env.ROOF_SHADOW_POSTING='synthetic_only';
  process.env.ROOF_AR_SHADOW_POSTING='synthetic_only';
  process.env.ROOF_CASH_SHADOW_POSTING='synthetic_only';process.env.ROOF_DISBURSEMENT_SHADOW_POSTING='synthetic_only';
  const adapter=syntheticDeliveryAdapter(pool,adapterKey);
  app=createApp({pool,identity,deliveries:{adapter},contracts:{syntheticConversions:true,verifier:adapter}});await registerWeb(app,path.resolve('../../dist'));await app.listen({host:'127.0.0.1',port:8787});
  worker=startProcessingWorker(pool,workerMember.id);
  console.log('Synthetic preview http://127.0.0.1:8787/ — username admin / password admin. Existing records preserved.');
  await new Promise(resolve=>{process.once('SIGINT',resolve);process.once('SIGTERM',resolve);});
}finally{await worker?.stop();app?.server.closeAllConnections();await app?.close();await issuer?.close();await pool.end();await owner.end();}
