import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import path from 'node:path';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {tenantAWriter,branchAId,branchA2Id} from '../../dist/tests/helpers/principals.js';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {provisionMembership,operatingGrants,optionalOperatingGrants} from '../../dist/scripts/provision-identity.js';

const phase=process.argv[2];
if(!/^P9(?:C[H-Z]|D[A-N])$/.test(phase)||process.env.ROOF_BROWSER_SYNTHETIC!=='roof_phase2a_synthetic')throw Error('Expected a Phase 9 scenario in a marked synthetic database.');
const {verify}=await import('./comparative-statements-'+phase.slice(2).toLowerCase()+'.mjs');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const db=await setupDatabase();
let app,issuer,browser,listener;
try{
  issuer=await testIssuer();
  listener=createServer();
  await new Promise((resolve,reject)=>listener.once('error',reject).listen(0,'127.0.0.1',resolve));
  const port=listener.address().port,origin='http://127.0.0.1:'+port;
  const identity=await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,
    ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
  app=createApp({pool:db.pool,identity});await registerWeb(app,path.resolve('../../dist'));
  await new Promise((resolve,reject)=>listener.close(err=>err?reject(err):resolve()));
  listener=null;await app.listen({host:'127.0.0.1',port});
  browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
  const errors=[];
  async function login(name,{scope=tenantAWriter,branchIds=scope.entityId===tenantAWriter.entityId?[branchAId,branchA2Id]:scope.branchIds,grants=[...operatingGrants,...optionalOperatingGrants],open=true}={}){
    const subject=phase.toLowerCase()+'-'+name;
    const member=await provisionMembership(db.owner,{issuer:issuer.url,subject,tenantId:scope.tenantId,entityId:scope.entityId,
      branchIds,grants,operator:'comparative-statements-browser',reason:'Isolated comparative statements workflow'});
    issuer.control.subject=subject;
    const context=await browser.newContext({timezoneId:'America/Chicago'}),page=await context.newPage();
    page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
    const nav=page.getByRole('navigation',{name:'Main navigation',exact:true});await nav.waitFor();
    if(open){await nav.getByRole('button',{name:'Comparative statements',exact:true}).click();await page.getByRole('heading',{name:'Comparative statements',exact:true,level:1}).waitFor();}
    return {page,context,origin,ctx:{...scope,subject:member.id,branchIds,grants}};
  }
  const summary=await verify({phase,db,origin,login});
  assert.deepEqual(errors,[]);assert.ok(issuer.control.pkceChecked);assert.equal(typeof summary,'string');assert.ok(summary.length>24);
  console.log(phase+' signed-in Chromium '+summary);
}finally{
  if(listener?.listening)await new Promise(resolve=>listener.close(resolve));
  await browser?.close();await app?.close();await issuer?.close();await db.close();
}
