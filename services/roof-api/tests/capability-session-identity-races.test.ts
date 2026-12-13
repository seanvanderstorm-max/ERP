/** Synthetic login-binding concurrency qualification only; no production identity. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import type {PoolClient} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {createSessionIdentityScratch} from './helpers/capability-session-identity.js';
import {issueMemberCapability} from './helpers/capability-live-authorization.js';
import {tenantAWriter,branchAId} from './helpers/principals.js';
import {withScope} from '../src/db/scope.js';

const memberA='00000000-0000-4000-8000-000000000155';
const memberB='00000000-0000-4000-8000-000000000156';
const kind='bulk-import-v1:jobs';
const payload={accepted:1,mappings:[{sourceId:' id 01 ',destinationId:'00000000-0000-4000-8000-000000000001'}]};
const enabled=!!process.env.ROOF_SYNTHETIC_ADMIN_URL;

async function fixture(){
 const db=await setupDatabase(),admin=new Pool({connectionString:process.env.ROOF_SYNTHETIC_ADMIN_URL,max:1});
 try{
  const scratch=await createSessionIdentityScratch(db.owner,admin,memberA,memberB);
  try{
   const {q}=scratch;
   await withScope(db.owner,tenantAWriter,tx=>tx.query(`INSERT INTO ${q}.scope VALUES($1,$2,'jobs',true)`,[tenantAWriter.tenantId,tenantAWriter.entityId]));
   await db.owner.query(`INSERT INTO ${q}.authorization_branch VALUES($1,$2,$3,false)`,[tenantAWriter.tenantId,tenantAWriter.entityId,branchAId]);
   await db.owner.query(`INSERT INTO ${q}.authorization_member VALUES($1,$2,$3,false,ARRAY[$4::uuid],ARRAY['jobs:create'])`,[tenantAWriter.tenantId,tenantAWriter.entityId,memberA,branchAId]);
   return {db,admin,scratch};
  }catch(error){await scratch.dispose();throw error;}
 }catch(error){await admin.end();await db.close();throw error;}
}
async function dispose(f:Awaited<ReturnType<typeof fixture>>){
 const {db,admin,scratch}=f; const {names,schema}=scratch;
 try{
  await scratch.dispose();
  assert.equal((await db.owner.query('SELECT 1 FROM pg_roles WHERE rolname=ANY($1::text[])',[names])).rowCount,0,'temporary login roles removed');
  assert.equal((await db.owner.query('SELECT 1 FROM pg_namespace WHERE nspname=$1',[schema])).rowCount,0,'temporary schema removed');
 }finally{await admin.end();await db.close();}
}

test('a committed login-binding revocation wins against a waiting synthetic capture',{skip:!enabled},async()=>{
 const f=await fixture(),{db,scratch}=f,{q,schema,pools}=scratch;const login=pools[0];assert.ok(login);let blocker:PoolClient|undefined,pending:Promise<unknown>|undefined;
 try{
  const token=await issueMemberCapability(db.owner,schema,tenantAWriter,memberA,branchAId,'revoked-binding',payload);
  blocker=await db.owner.connect();await blocker.query('BEGIN');
  await blocker.query(`DELETE FROM ${q}.login_binding WHERE member_id=$1`,[memberA]);
  pending=login.query(`SELECT ${q}.session_capture($1,$2,$3,$4::jsonb)`,[token,kind,'revoked-binding',JSON.stringify(payload)]).then(()=>null,(error:unknown)=>error);
  assert.equal(await Promise.race([pending,new Promise(resolve=>setTimeout(()=>resolve('waiting'),150))]),'waiting','capture must wait for binding lock');
  await blocker.query('COMMIT');blocker.release();blocker=undefined;
  const error=await pending;assert.ok(error instanceof Error);assert.match(error.message,/identity denied/);
  assert.equal((await db.owner.query(`SELECT used FROM ${q}.capability WHERE token_hash=sha256(decode($1,'hex'))`,[token])).rows[0].used,false);
  await withScope(db.owner,tenantAWriter,async c=>{for(const table of ['receipt','marker','entry'])assert.equal((await c.query(`SELECT count(*)::int AS n FROM ${q}.${table}`)).rows[0].n,0);});
 }finally{if(blocker){await blocker.query('ROLLBACK');blocker.release();}await pending;await dispose(f);}
});

test('a successful synthetic capture holds its login-binding lock until commit',{skip:!enabled},async()=>{
 const f=await fixture(),{db,scratch}=f,{q,schema,pools}=scratch;const login=pools[0];assert.ok(login);let holder:PoolClient|undefined,changer:PoolClient|undefined;
 try{
  const token=await issueMemberCapability(db.owner,schema,tenantAWriter,memberA,branchAId,'capture-first',payload);
  holder=await login.connect();await holder.query('BEGIN');
  assert.equal((await holder.query(`SELECT ${q}.session_capture($1,$2,$3,$4::jsonb) AS result`,[token,kind,'capture-first',JSON.stringify(payload)])).rows[0].result,'captured');
  changer=await db.owner.connect();await changer.query('BEGIN');await changer.query("SET LOCAL lock_timeout='100ms'");
  await assert.rejects(changer.query(`DELETE FROM ${q}.login_binding WHERE member_id=$1`,[memberA]),{code:'55P03'});
  await changer.query('ROLLBACK');changer.release();changer=undefined;
  await holder.query('COMMIT');holder.release();holder=undefined;
  await db.owner.query(`DELETE FROM ${q}.login_binding WHERE member_id=$1`,[memberA]);
  const next=await issueMemberCapability(db.owner,schema,tenantAWriter,memberA,branchAId,'after-revoke',payload);
  await assert.rejects(login.query(`SELECT ${q}.session_capture($1,$2,$3,$4::jsonb)`,[next,kind,'after-revoke',JSON.stringify(payload)]),/identity denied/);
  assert.equal((await db.owner.query(`SELECT used FROM ${q}.capability WHERE token_hash=sha256(decode($1,'hex'))`,[next])).rows[0].used,false);
 }finally{if(changer){await changer.query('ROLLBACK');changer.release();}if(holder){await holder.query('ROLLBACK');holder.release();}await dispose(f);}
});
