/** Synthetic PostgreSQL login isolation experiment, not a production design. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {createSessionIdentityScratch} from './helpers/capability-session-identity.js';
import {issueMemberCapability} from './helpers/capability-live-authorization.js';
import {tenantAWriter,branchAId} from './helpers/principals.js';
import {withScope} from '../src/db/scope.js';

const memberA='00000000-0000-4000-8000-000000000155';
const memberB='00000000-0000-4000-8000-000000000156';
const kind='bulk-import-v1:jobs';
const payload={accepted:1,mappings:[{sourceId:' id 01 ',destinationId:'00000000-0000-4000-8000-000000000001'}]};

test('distinct synthetic login identities reject another member bearer without consuming it',{skip:!process.env.ROOF_SYNTHETIC_ADMIN_URL},async()=>{
 const db=await setupDatabase(),admin=new Pool({connectionString:process.env.ROOF_SYNTHETIC_ADMIN_URL,max:1});let scratch:Awaited<ReturnType<typeof createSessionIdentityScratch>>|undefined;
 try{
  scratch=await createSessionIdentityScratch(db.owner,admin,memberA,memberB);
  const {q,schema,pools,names}=scratch;const [a,b]=pools;
  assert.ok(a&&b);
  await withScope(db.owner,tenantAWriter,tx=>tx.query(`INSERT INTO ${q}.scope VALUES($1,$2,'jobs',true)`,[tenantAWriter.tenantId,tenantAWriter.entityId]));
  await db.owner.query(`INSERT INTO ${q}.authorization_branch VALUES($1,$2,$3,false)`,[tenantAWriter.tenantId,tenantAWriter.entityId,branchAId]);
  for(const member of [memberA,memberB])await db.owner.query(`INSERT INTO ${q}.authorization_member VALUES($1,$2,$3,false,ARRAY[$4::uuid],ARRAY['jobs:create'])`,[tenantAWriter.tenantId,tenantAWriter.entityId,member,branchAId]);
  assert.equal((await a.query('SELECT session_user AS u')).rows[0].u,names[0]);
  assert.equal((await b.query('SELECT session_user AS u')).rows[0].u,names[1]);
  const token=await issueMemberCapability(db.owner,schema,tenantAWriter,memberA,branchAId,'bound',payload);
  const call=(pool:typeof a)=>pool.query(`SELECT ${q}.session_capture($1,$2,$3,$4::jsonb) AS result`,[token,kind,'bound',JSON.stringify(payload)]);
  await b.query("SELECT set_config('app.member_id',$1,false),set_config('app.tenant_id',$2,false)",[memberA,tenantAWriter.tenantId]);
  await assert.rejects(call(b),/identity denied/);
  assert.equal((await db.owner.query(`SELECT used FROM ${q}.capability WHERE token_hash=sha256(decode($1,'hex'))`,[token])).rows[0].used,false);
  await assert.rejects(b.query(`SET ROLE "${names[0]}"`),{code:'42501'});
  await assert.rejects(b.query(`SET ROLE roof_ops_runtime`),{code:'42501'});
  await assert.rejects(b.query(`SET SESSION AUTHORIZATION "${names[0]}"`),{code:'42501'});
  await assert.rejects(b.query(`SELECT ${q}.member_capture($1,$2,$3,$4::jsonb)`,[token,kind,'bound',JSON.stringify(payload)]),{code:'42501'});
  await assert.rejects(b.query(`SELECT * FROM ${q}.login_binding`),{code:'42501'});
  await db.owner.query(`DELETE FROM ${q}.login_binding WHERE member_id=$1`,[memberA]);
  await assert.rejects(call(a),/identity denied/);
  assert.equal((await db.owner.query(`SELECT used FROM ${q}.capability WHERE token_hash=sha256(decode($1,'hex'))`,[token])).rows[0].used,false);
  await db.owner.query(`INSERT INTO ${q}.login_binding(role_oid,member_id) SELECT oid,$1 FROM pg_roles WHERE rolname=$2`,[memberA,names[0]]);
  assert.equal((await call(a)).rows[0].result,'captured');
  await assert.rejects(call(a));
  await withScope(db.owner,tenantAWriter,async c=>{for(const table of ['receipt','marker','entry'])assert.equal((await c.query(`SELECT count(*)::int AS n FROM ${q}.${table}`)).rows[0].n,1);});
  await scratch.dispose();scratch=undefined;
  const remaining=await db.owner.query('SELECT rolname FROM pg_roles WHERE rolname=ANY($1::text[])',[names]);
  assert.equal(remaining.rowCount,0,'synthetic login roles must be removed');
  assert.equal((await db.owner.query('SELECT 1 FROM pg_namespace WHERE nspname=$1',[schema])).rowCount,0,'synthetic schema must be removed');
 }finally{await scratch?.dispose();await admin.end();await db.close();}
});
