import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {test} from 'node:test';
import {createIdentityService,identityEnvironment} from '../src/auth/identity.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {provisionMembership} from '../scripts/provision-identity.js';
import {setupDatabase} from './helpers/database.js';
import {testIssuer} from './helpers/issuer.js';
import {tenantAWriter,tenantBWriter} from './helpers/principals.js';

test('personal email wording survives sessions and enforces membership, CSRF and revision checks', async () => {
  const db = await setupDatabase();
  const issuer = await testIssuer();
  const origin = 'http://127.0.0.1:8787';
  const identity = await createIdentityService(db.pool, identityEnvironment({
    ROOF_AUTH_ORIGIN:origin, ROOF_OIDC_ISSUER:issuer.url, ROOF_OIDC_CLIENT_ID:'roof-test',
    ROOF_AUTH_INSECURE_LOOPBACK:'true', NODE_ENV:'test'
  }));
  const app = createApp({pool:db.pool, identity});
  const path = '/v1/me/collection-email-templates';
  const ids = ['supplement-possible','supplement-submitted','final-approved-invoice'] as const;
  const draft = {subject:'Following up',body:'Hello,\n\nPlease reply to me.\nThank you!',expectedVersion:null};
  async function member(subject:string, grant:string, ctx = tenantAWriter) {
    return provisionMembership(db.owner, {subject, grants:[grant], issuer:issuer.url,
      tenantId:ctx.tenantId, entityId:ctx.entityId, branchIds:[...ctx.branchIds],
      operator:'template-test', reason:'Synthetic personal wording test'});
  }
  async function session(memberId:string) {
    const token = randomBytes(32).toString('base64url');
    const hash = createHash('sha256').update(token).digest('base64url');
    await db.owner.query('INSERT INTO roof_ops.identity_session(token_hash,member_id) VALUES ($1,$2)',[hash,memberId]);
    const cookie = 'roof_session='+token;
    const result = await app.inject({url:'/auth/session',headers:{cookie}});
    assert.equal(result.statusCode,200,result.body);
    return {origin,cookie,'x-csrf-token':result.json().csrfToken as string};
  }
  type Headers = Awaited<ReturnType<typeof session>>;
  const get = (headers:Headers) => app.inject({url:path,headers});
  const put = (id:string, headers:Headers, payload:object = draft) =>
    app.inject({method:'PUT',url:path+'/'+id,headers,payload});
  const reset = (id:string, headers:Headers, version:string) =>
    app.inject({method:'DELETE',url:path+'/'+id,headers,payload:{expectedVersion:version}});
  try {
    const a = await member('collector','billing:read');
    const b = await member('coworker','cash:read');
    const c = await member('other-company','billing:read',tenantBWriter);
    const alice = await session(a.id), bob = await session(b.id), other = await session(c.id);
    assert.equal((await app.inject(path)).statusCode,401);
    assert.equal((await put(ids[0],{...alice,'x-csrf-token':''})).statusCode,403);
    assert.equal((await put(ids[0],{...alice,origin:'https://unrelated.invalid'})).statusCode,403);
    assert.equal((await put(ids[0],alice,{...draft,recipient:'collector@example.invalid'})).statusCode,400);
    assert.equal((await put(ids[0],alice,{...draft,memberId:b.id})).statusCode,400);
    assert.equal((await put(ids[0],alice,{...draft,subject:'hello\nsecond line'})).statusCode,400);
    assert.equal((await put(ids[0],alice,{...draft,body:'   '})).statusCode,400);
    assert.equal((await put('unrecognized',alice)).statusCode,400);
    for (const id of ids) {
      const result = await put(id,alice,{...draft,subject:id});
      assert.equal(result.statusCode,200,result.body);
      assert.equal(result.json().template.subject,id);
    }
    const reloaded = await get(await session(a.id));
    assert.equal(reloaded.statusCode,200,reloaded.body);
    assert.equal(reloaded.headers['cache-control'],'no-store');
    assert.deepEqual(reloaded.json().templates.map((t:{templateId:string})=>t.templateId),[...ids].sort());
    const template = reloaded.json().templates.find((t:{templateId:string})=>t.templateId===ids[0]);
    assert.equal(template.body,draft.body);
    assert.equal((await put(ids[0],alice)).statusCode,409);
    for (const user of [bob,other]) {
      assert.deepEqual((await get(user)).json(),{templates:[]});
      assert.equal((await reset(ids[0],user,template.version)).statusCode,409);
      assert.equal((await put(ids[0],user,{...draft,expectedVersion:template.version})).statusCode,409);
      assert.equal((await put(ids[0],user)).statusCode,200);
    }
    const ownRows = await withScope(db.pool,tenantAWriter,async client => {
      await client.query("SELECT set_config('app.email_template_member_id',$1,true)",[b.id]);
      return (await client.query('SELECT member_id FROM roof_ops.member_email_template')).rows;
    });
    assert.deepEqual(ownRows,[{member_id:b.id}]);
    const edits = await Promise.all(['wording A','wording B'].map(subject =>
      put(ids[0],alice,{...draft,subject,expectedVersion:template.version})));
    assert.deepEqual(edits.map(r=>r.statusCode).sort(),[200,409]);
    const saved = edits.find(r=>r.statusCode===200)!.json().template;
    assert.equal((await reset(ids[0],alice,template.version)).statusCode,409);
    assert.equal((await reset(ids[0],{...alice,'x-csrf-token':''},saved.version)).statusCode,403);
    assert.equal((await reset(ids[0],alice,saved.version)).statusCode,200);
    assert.deepEqual((await get(alice)).json().templates.map((t:{templateId:string})=>t.templateId),ids.slice(1).sort());
    assert.equal((await get(bob)).json().templates[0].subject,draft.subject);
    await db.owner.query('UPDATE roof_ops.identity_member SET grants=$2 WHERE id=$1',[a.id,['customers:read']]);
    assert.equal((await get(alice)).statusCode,403);
    assert.equal((await put(ids[0],alice)).statusCode,403);
  } finally {
    await app.close();
    await issuer.close();
    await db.close();
  }
});
