import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {FastifyInstance} from 'fastify';
import {createApp} from '../src/http/app.js';
import {setupDatabase} from './helpers/database.js';
import {authenticateTest,tenantAWriter,tenantAId,entityAId,branchAId,branchA2Id,tenantBId,entityBId,branchBId} from './helpers/principals.js';
import {testIssuer} from './helpers/issuer.js';
import {createRecord} from '../src/commands/receipt.js';

test('injected P1A authenticator cannot expose a fallback login',async()=>{
  // Updated to a normal negative test once the identity service is integrated:
  // an injected test authenticator must never expose an accidental login fallback.
  const db=await setupDatabase(),app=createApp({pool:db.pool,authenticate:authenticateTest});
  try{assert.equal((await app.inject('/auth/login')).statusCode,503);}finally{await app.close();await db.close();}
});

test('OIDC, durable sessions, live grants and CSRF protect operating records',async()=>{
  const {createIdentityService,identityEnvironment}=await import('../src/auth/identity.js');
  const {provisionMembership}=await import('../scripts/provision-identity.js');
  const db=await setupDatabase(),issuer=await testIssuer();
  const origin='http://127.0.0.1:8787';
  let app:FastifyInstance;
  try{
    const cfg=identityEnvironment({ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true',NODE_ENV:'test'});
    const makeApp=async()=>createApp({pool:db.pool,identity:await createIdentityService(db.pool,cfg)});
    app=await makeApp();
    assert.equal((await app.inject('/ready')).statusCode,200);
    const member=await provisionMembership(db.owner,{issuer:issuer.url,subject:'test-user-a',tenantId:tenantAId,entityId:entityAId,branchIds:[branchAId],grants:['scope:read','customers:read','customers:create','properties:read','jobs:read','documents:read','documents:upload'],operator:'synthetic-test-operator',reason:'Explicit synthetic pilot assignment'});
    await provisionMembership(db.owner,{issuer:issuer.url,subject:'test-user-b',tenantId:tenantBId,entityId:entityBId,branchIds:[branchBId],grants:['scope:read','customers:read','customers:create','jobs:read'],operator:'synthetic-test-operator',reason:'Second synthetic company'});
    const getCookie=(response:any)=>{const raw=response.headers['set-cookie'];return (Array.isArray(raw)?raw:[raw]).filter(Boolean).map((s:string)=>s.split(';')[0]).join('; ');};
    const begin=async()=>{
      const response=await app!.inject('/auth/login');assert.equal(response.statusCode,302);
      const authorization=new URL(response.headers.location!);assert.equal(authorization.searchParams.get('code_challenge_method'),'S256');
      const callback=await fetch(authorization,{redirect:'manual'});
      return {cookie:getCookie(response),url:new URL(callback.headers.get('location')!).pathname+new URL(callback.headers.get('location')!).search};
    };
    const login=async()=>{const flow=await begin(),res=await app!.inject({url:flow.url,headers:{cookie:flow.cookie}});assert.equal(res.statusCode,302,res.body);return getCookie(res).split('; ').filter(s=>s.startsWith('roof_session=')).join('; ');};
    const scope='/v1/operating-records/scope',customers='/v1/operating-records/customers';
    assert.equal((await app.inject(scope)).statusCode,401);
    const flow=await begin();
    assert.match(String((await app.inject('/auth/login')).headers['set-cookie']),/HttpOnly; SameSite=Lax/);
    const wrongState=await begin();
    assert.equal((await app.inject({url:wrongState.url.replace(/state=[^&]+/,'state=wrong'),headers:{cookie:wrongState.cookie}})).statusCode,401);
    const expiredAttempt=await begin();
    await db.owner.query("UPDATE roof_ops.identity_login SET expires_at=clock_timestamp()-interval '1 second'");
    assert.equal((await app.inject({url:expiredAttempt.url,headers:{cookie:expiredAttempt.cookie}})).statusCode,401);
    // Start a fresh valid flow after expiring all outstanding attempts.
    Object.assign(flow,await begin());
    assert.equal((await app.inject({url:flow.url,headers:{cookie:'roof_login=wrong'}})).statusCode,401);
    const valid=await app.inject({url:flow.url,headers:{cookie:flow.cookie}});assert.equal(valid.statusCode,302,valid.body);
    assert.equal((await app.inject({url:flow.url,headers:{cookie:flow.cookie}})).statusCode,401);
    let cookie=getCookie(valid).split('; ').filter(s=>s.startsWith('roof_session=')).join('; ');
    const session=await app.inject({url:'/auth/session',headers:{cookie}});assert.equal(session.statusCode,200);
    const csrf=session.json().csrfToken;assert.ok(csrf.length>=43);
    const resolved=await app.inject({url:scope,headers:{cookie,'x-tenant-id':tenantBId,'x-entity-id':entityBId}});
    assert.equal(resolved.statusCode,200);assert.equal(resolved.json().tenants[0].id,tenantAId);assert.equal(resolved.json().branches.length,1);
    const headers={cookie,origin,'x-csrf-token':csrf,'idempotency-key':'identity-create'};
    assert.equal((await app.inject({url:scope,headers:{cookie,authorization:'Bearer forged'}})).statusCode,401);
    for(const h of [{cookie},{...headers,origin:'https://evil.invalid'},{...headers,'x-csrf-token':'bad'}])assert.equal((await app.inject({method:'POST',url:customers,headers:h,payload:{displayName:'Denied'}})).statusCode,403);
    assert.equal((await app.inject({method:'POST',url:customers,headers,payload:{displayName:'Bad authority',tenantId:tenantBId}})).statusCode,400);
    const created=await app.inject({method:'POST',url:customers,headers,payload:{displayName:'OIDC synthetic customer'}});assert.equal(created.statusCode,201,created.body);
    const id=created.json().record.id;
    const property=(await createRecord(db.pool,tenantAWriter,{kind:'properties',key:'cookie-doc-property',payload:{customerId:id,addressLine1:'1 Synthetic Cookie',city:'Austin',stateCode:'TX',postalCode:'00750'}})).result.record;
    const job=(await createRecord(db.pool,tenantAWriter,{kind:'jobs',key:'cookie-doc-job',payload:{customerId:id,propertyId:property.id,branchId:branchAId,number:'COOKIE-DOC',name:'Synthetic cookie document job'}})).result.record;
    const fileUrl=`/v1/jobs/${job.id}/documents`,fileBytes=Buffer.from('%PDF-1.7\nCookie authorization evidence\n%%EOF\n');
    const fileHeaders={...headers,'idempotency-key':'cookie-document','content-type':'application/octet-stream','x-document-name':'evidence.pdf','x-document-type':'application/pdf'};
    assert.equal((await app.inject({method:'POST',url:fileUrl,headers:{...fileHeaders,'x-csrf-token':'wrong'},payload:fileBytes})).statusCode,403);
    assert.equal((await app.inject({method:'POST',url:fileUrl,headers:{...fileHeaders,origin:'https://evil.invalid'},payload:fileBytes})).statusCode,403);
    const file=await app.inject({method:'POST',url:fileUrl,headers:fileHeaders,payload:fileBytes});assert.equal(file.statusCode,201,file.body);assert.equal(file.json().version.scanState,'quarantined');
    assert.equal((await app.inject({url:`${fileUrl}/${file.json().document.id}/versions/${file.json().version.id}/content`,headers:{cookie}})).statusCode,409);
    await db.owner.query('UPDATE roof_ops.identity_member SET grants=$2 WHERE id=$1',[member.id,['scope:read','customers:read']]);
    assert.equal((await app.inject({method:'POST',url:customers,headers,payload:{displayName:'OIDC synthetic customer'}})).statusCode,403);
    assert.equal((await app.inject({method:'POST',url:fileUrl,headers:fileHeaders,payload:fileBytes})).statusCode,403);
    await db.owner.query('UPDATE roof_ops.identity_member SET branch_ids=$2 WHERE id=$1',[member.id,[branchA2Id]]);
    const moved=await app.inject({url:scope,headers:{cookie}});assert.deepEqual(moved.json().branches.map((b:any)=>b.id),[branchA2Id]);
    // Restart the application/pool-facing adapter; persisted session remains usable.
    await app.close();app=await makeApp();
    assert.equal((await app.inject({url:customers+'/'+id,headers:{cookie}})).statusCode,200);
    issuer.control.subject='test-user-b';const other=await login();
    assert.equal((await app.inject({url:customers+'/'+id,headers:{cookie:other,'x-tenant-id':tenantAId}})).statusCode,404);
    await db.owner.query('UPDATE roof_ops.identity_member SET disabled_at=clock_timestamp() WHERE id=$1',[member.id]);
    assert.equal((await app.inject({url:scope,headers:{cookie}})).statusCode,401);
    await db.owner.query('UPDATE roof_ops.identity_member SET disabled_at=NULL WHERE id=$1',[member.id]);
    await db.owner.query("UPDATE roof_ops.identity_session SET expires_at=clock_timestamp()-interval '1 second' WHERE member_id=$1",[member.id]);
    assert.equal((await app.inject({url:scope,headers:{cookie}})).statusCode,401);
    issuer.control.subject='test-user-a';cookie=await login();
    await db.owner.query("UPDATE roof_ops.identity_session SET last_seen_at=clock_timestamp()-interval '31 minutes' WHERE member_id=$1",[member.id]);
    assert.equal((await app.inject({url:scope,headers:{cookie}})).statusCode,401);
    cookie=await login();const current=(await app.inject({url:'/auth/session',headers:{cookie}})).json();
    assert.equal((await app.inject({method:'POST',url:'/auth/logout',headers:{cookie,origin,'x-csrf-token':current.csrfToken}})).statusCode,204);
    assert.equal((await app.inject({url:scope,headers:{cookie}})).statusCode,401);
    for(const fault of ['issuer','audience','nonce','expired','signature']){
      issuer.control.fault=fault;const attempt=await begin();
      assert.equal((await app.inject({url:attempt.url,headers:{cookie:attempt.cookie}})).statusCode,401,fault);
    }
    issuer.control.fault='';issuer.control.subject='unprovisioned';
    const missing=await begin();assert.equal((await app.inject({url:missing.url,headers:{cookie:missing.cookie}})).statusCode,403);
    issuer.control.subject='test-user-a';await issuer.control.rotate();
    assert.ok(await login()); // Same client, prepublished rotation key, no restart/cache reset.
    assert.equal(issuer.control.pkceChecked,true);
    await assert.rejects(db.pool.query('UPDATE roof_ops.identity_member SET grants=$1 WHERE id=$2',[['records:export'],member.id]),/permission denied/i);
    await assert.rejects(db.pool.query('DELETE FROM roof_ops.identity_audit'),/permission denied/i);
    const audit=await db.owner.query('SELECT action FROM roof_ops.identity_audit');assert.ok(audit.rows.some(r=>r.action==='login'));assert.ok(audit.rows.some(r=>r.action==='logout'));assert.ok(audit.rows.some(r=>r.action==='membership.provision'));
    const raw=cookie.split('=')[1]!;assert.equal((await db.owner.query('SELECT 1 FROM roof_ops.identity_session WHERE token_hash=$1',[raw])).rowCount,0);
    await assert.rejects(provisionMembership(db.owner,{issuer:issuer.url,subject:'cross-scope',tenantId:tenantAId,entityId:entityAId,branchIds:[branchBId],grants:['scope:read'],operator:'test',reason:'must fail'}));
    await assert.rejects(provisionMembership(db.owner,{issuer:issuer.url,subject:'wildcard',tenantId:tenantAId,entityId:entityAId,branchIds:[branchAId],grants:['*'],operator:'test',reason:'must fail'}));
    for(let i=0;i<121;i++)await app.inject('/auth/session');
    assert.equal((await app.inject('/auth/session')).statusCode,429);
    const secureApp=createApp({pool:db.pool,identity:await createIdentityService(db.pool,{...cfg,origin:'https://roof.example'})});
    try{const secureCookie=String((await secureApp.inject('/auth/login')).headers['set-cookie']);assert.match(secureCookie,/__Host-roof_login=/);assert.match(secureCookie,/; Secure/);assert.ok(!secureCookie.includes('Domain='));}finally{await secureApp.close();}
    for(const env of [
      {ROOF_AUTH_ORIGIN:'https://roof.example',ROOF_OIDC_ISSUER:'http://issuer.example',ROOF_OIDC_CLIENT_ID:'id'},
      {ROOF_AUTH_ORIGIN:origin,ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'id',ROOF_AUTH_INSECURE_LOOPBACK:'true',NODE_ENV:'production'},
    ])assert.throws(()=>identityEnvironment(env));
  }finally{await app!?.close();await issuer.close();await db.close();}
});
