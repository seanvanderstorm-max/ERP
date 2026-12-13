import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {testIssuer} from './helpers/issuer.js';
import {tenantAWriter,tenantAId,entityAId,branchAId} from './helpers/principals.js';
import {provisionMembership,operatingGrants,optionalOperatingGrants} from '../scripts/provision-identity.js';
import {createIdentityService,identityEnvironment} from '../src/auth/identity.js';
import {createApp} from '../src/http/app.js';
import {createRecord} from '../src/commands/receipt.js';
import {claimCommand} from '../src/claims/service.js';

const data={title:'Mortgage endorsement',category:'mortgage_endorsement',status:'waiting',partyRole:'mortgagee',partyName:'Synthetic lender',amountCents:'3000000',fundsStage:'check_reported_received',observedDate:'2026-01-01',followUpDate:'2027-01-01',notes:'Reported only'};
const claimData={carrier:'Synthetic carrier',claimReference:'TEST-HTTP',lossDate:'2026-01-01',adjusterName:'',adjusterContact:'',status:'reported',notes:''};

test('registered collection routes enforce real synthetic identity, CSRF, shape and dedicated grants in the actual app',async()=>{
 const db=await setupDatabase(),issuer=await testIssuer(),origin='http://127.0.0.1:8787';
 const cfg=identityEnvironment({ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true',NODE_ENV:'test'});
 const identity=await createIdentityService(db.pool,cfg),app=createApp({pool:db.pool,identity});
 try{
  const grants=[...operatingGrants,...optionalOperatingGrants];
  const member=await provisionMembership(db.owner,{issuer:issuer.url,subject:'test-user-a',tenantId:tenantAId,entityId:entityAId,branchIds:[branchAId],grants,operator:'test',reason:'Synthetic collection HTTP authorization'});
  const ctx={...tenantAWriter,subject:member.id,branchIds:[branchAId],grants};
  const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'collection-http-customer',payload:{displayName:'Synthetic'}})).result.record;
  const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'collection-http-property',payload:{customerId:customer.id,addressLine1:'1 Test',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
  const job=(await createRecord(db.pool,ctx,{kind:'jobs',key:'collection-http-job',payload:{customerId:customer.id,propertyId:property.id,branchId:branchAId,number:'HTTP-COLLECTION',name:'Synthetic'}})).result.record;
  const claim=(await claimCommand(db.pool,ctx,'create',{jobId:job.id,jobRevision:job.revision,data:claimData},'collection-http-claim')).result.record;
  const path='/v1/claim-collection-observations',payload={claimId:claim.id,claimRevision:claim.revision,data};
  assert.equal((await app.inject({url:path+'?claimId='+claim.id})).statusCode,401);
  assert.equal((await app.inject({method:'POST',url:path,payload})).statusCode,401);
  const getCookie=(response:any)=>{const raw=response.headers['set-cookie'];return (Array.isArray(raw)?raw:[raw]).filter(Boolean).map((s:string)=>s.split(';')[0]).join('; ');};
  const start=await app.inject('/auth/login');assert.equal(start.statusCode,302);
  const authorization=new URL(start.headers.location!),redirect=await fetch(authorization,{redirect:'manual'});
  const destination=new URL(redirect.headers.get('location')!),callback=await app.inject({url:destination.pathname+destination.search,headers:{cookie:getCookie(start)}});assert.equal(callback.statusCode,302,callback.body);
  const cookie=getCookie(callback).split('; ').find(s=>s.startsWith('roof_session='));assert.ok(cookie);
  const session=await app.inject({url:'/auth/session',headers:{cookie}});assert.equal(session.statusCode,200);const csrf=session.json().csrfToken;
  const headers={cookie,origin,'x-csrf-token':csrf,'idempotency-key':'collection-http-create'};
  // Simulate a browser whose cookie changes accounts while an old command is
  // suspended. The old session's token must never authorize the new cookie.
  await provisionMembership(db.owner,{issuer:issuer.url,subject:'test-user-b',tenantId:tenantAId,entityId:entityAId,branchIds:[branchAId],grants,operator:'test',reason:'Synthetic collection cookie-swap authorization'});
  issuer.control.subject='test-user-b';
  const startB=await app.inject('/auth/login');assert.equal(startB.statusCode,302);
  const redirectB=await fetch(new URL(startB.headers.location!),{redirect:'manual'}),destinationB=new URL(redirectB.headers.get('location')!);
  const callbackB=await app.inject({url:destinationB.pathname+destinationB.search,headers:{cookie:getCookie(startB)}});assert.equal(callbackB.statusCode,302,callbackB.body);
  const cookieB=getCookie(callbackB).split('; ').find(s=>s.startsWith('roof_session='));assert.ok(cookieB);
  const sessionB=await app.inject({url:'/auth/session',headers:{cookie:cookieB}});assert.equal(sessionB.statusCode,200);assert.notEqual(sessionB.json().csrfToken,csrf);
  assert.equal((await app.inject({url:path+'?claimId='+claim.id,headers:{cookie:cookieB}})).statusCode,200,'B has actual read access');
  const swapped=await app.inject({method:'POST',url:path,headers:{...headers,cookie:cookieB,'idempotency-key':'collection-cookie-swap'},payload});
  assert.equal(swapped.statusCode,403,'A token cannot authorize B cookie');
  const afterSwap=await app.inject({url:path+'?claimId='+claim.id,headers:{cookie:cookieB}});
  assert.equal(afterSwap.statusCode,200);assert.equal(afterSwap.json().items.length,0,'cookie-swapped command did not create an observation');
  for(const h of [{cookie},{...headers,origin:'https://evil.invalid'},{...headers,'x-csrf-token':'bad'}])assert.equal((await app.inject({method:'POST',url:path,headers:h,payload})).statusCode,403);
  assert.equal((await app.inject({method:'POST',url:path,headers:{cookie,origin,'x-csrf-token':csrf},payload})).statusCode,400);
  assert.equal((await app.inject({method:'POST',url:path,headers,payload:{...payload,unexpected:true}})).statusCode,400);
  assert.equal((await app.inject({url:path+'?claimId='+claim.id+'&unexpected=1',headers:{cookie}})).statusCode,400);
  const created=await app.inject({method:'POST',url:path,headers,payload});assert.equal(created.statusCode,201,created.body);const id=created.json().record.id;
  const replay=await app.inject({method:'POST',url:path,headers,payload});assert.equal(replay.statusCode,200);assert.equal(replay.json().record.id,id);
  const listed=await app.inject({url:path+'?claimId='+claim.id,headers:{cookie}});assert.equal(listed.statusCode,200);assert.equal(listed.headers['cache-control'],'no-store');assert.equal(listed.json().items.length,1);
  assert.equal((await app.inject({method:'PATCH',url:path+'/'+id,headers:{...headers,'idempotency-key':'collection-http-update'},payload:{data}})).statusCode,400);
  const updated=await app.inject({method:'PATCH',url:path+'/'+id,headers:{...headers,'idempotency-key':'collection-http-update','if-match':'1'},payload:{data:{...data,notes:'Updated reported note'}}});assert.equal(updated.statusCode,200,updated.body);
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'claim-collections:write') WHERE id=$1",[member.id]);
  assert.equal((await app.inject({method:'POST',url:path,headers,payload})).statusCode,403,'revoked dedicated write blocks even receipt replay');
  await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'claim-collections:read') WHERE id=$1",[member.id]);
  assert.equal((await app.inject({url:path+'?claimId='+claim.id,headers:{cookie}})).statusCode,403,'revoked dedicated read blocks existing observations');
 }finally{await app.close();await issuer.close();await db.close();}
});
