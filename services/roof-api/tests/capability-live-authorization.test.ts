/** Guarded synthetic qualification only; a bearer is not caller identity. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupDatabase} from './helpers/database.js';
import {createLiveAuthorizationScratch,issueMemberCapability} from './helpers/capability-live-authorization.js';
import {tenantAWriter,tenantBWriter,branchAId} from './helpers/principals.js';
import {withScope} from '../src/db/scope.js';

const member='00000000-0000-4000-8000-000000000155',kind='bulk-import-v1:jobs';
const payload={accepted:1,mappings:[{sourceId:' 001 雪 ',destinationId:'00000000-0000-4000-8000-000000000001'}]};
async function setup(db:Awaited<ReturnType<typeof setupDatabase>>,q:string){
 const c=tenantAWriter;
 await withScope(db.owner,c,tx=>tx.query(`INSERT INTO ${q}.scope VALUES($1,$2,'jobs',true)`,[c.tenantId,c.entityId]));
 await db.owner.query(`INSERT INTO ${q}.authorization_branch VALUES($1,$2,$3,false)`,[c.tenantId,c.entityId,branchAId]);
 await db.owner.query(`INSERT INTO ${q}.authorization_member VALUES($1,$2,$3,false,ARRAY[$4::uuid],ARRAY['jobs:create'])`,[c.tenantId,c.entityId,member,branchAId]);
}
const invoke=(pool:any,q:string,token:string,key:string,context=tenantAWriter)=>withScope(pool,context,c=>c.query(`SELECT ${q}.member_capture($1,$2,$3,$4::jsonb) AS result`,[token,kind,key,JSON.stringify(payload)]));
async function unused(db:any,q:string,token:string){return (await db.owner.query(`SELECT used FROM ${q}.capability WHERE token_hash=sha256(decode($1,'hex'))`,[token])).rows[0].used;}

test('synthetic member gate rechecks grant, membership and branch before consuming a capability',async()=>{
 const db=await setupDatabase();let scratch:Awaited<ReturnType<typeof createLiveAuthorizationScratch>>|undefined;
 try{scratch=await createLiveAuthorizationScratch(db.owner);const {q,schema}=scratch;await setup(db,q);
  const issue=(key:string)=>issueMemberCapability(db.owner,schema,tenantAWriter,member,branchAId,key,payload);
  const disabled=await issue('disabled');await db.owner.query(`UPDATE ${q}.authorization_member SET disabled=true`);
  await assert.rejects(invoke(db.pool,q,disabled,'disabled'),/authorization denied/);assert.equal(await unused(db,q,disabled),false);
  await db.owner.query(`UPDATE ${q}.authorization_member SET disabled=false,grants=ARRAY[]::text[]`);
  const grant=await issue('grant');await assert.rejects(invoke(db.pool,q,grant,'grant'),/authorization denied/);assert.equal(await unused(db,q,grant),false);
  await db.owner.query(`UPDATE ${q}.authorization_member SET grants=ARRAY['jobs:create'],branch_ids=ARRAY[]::uuid[]`);
  const removed=await issue('removed');await assert.rejects(invoke(db.pool,q,removed,'removed'),/authorization denied/);assert.equal(await unused(db,q,removed),false);
  await db.owner.query(`UPDATE ${q}.authorization_member SET branch_ids=ARRAY[$1::uuid]`,[branchAId]);await db.owner.query(`UPDATE ${q}.authorization_branch SET disabled=true`);
  const branch=await issue('branch');await assert.rejects(invoke(db.pool,q,branch,'branch'),/authorization denied/);assert.equal(await unused(db,q,branch),false);
  await db.owner.query(`UPDATE ${q}.authorization_branch SET disabled=false`);
  const good=await issue('good');assert.equal((await invoke(db.pool,q,good,'good')).rows[0].result,'captured');
  await assert.rejects(invoke(db.pool,q,good,'good'));
  await assert.rejects(withScope(db.pool,tenantAWriter,c=>c.query(`SELECT * FROM ${q}.authorization_member`)),{code:'42501'});
  await assert.rejects(withScope(db.pool,tenantAWriter,c=>c.query(`UPDATE ${q}.authorization_member SET disabled=false`)),{code:'42501'});
  await assert.rejects(withScope(db.pool,tenantAWriter,c=>c.query(`UPDATE ${q}.authorization_branch SET disabled=false`)),{code:'42501'});
  await assert.rejects(withScope(db.pool,tenantAWriter,c=>c.query(`SELECT ${q}.authorized_capture($1,$2,$3,$4::jsonb)`,[disabled,kind,'disabled',JSON.stringify(payload)])),{code:'42501'});
  await withScope(db.owner,tenantAWriter,async c=>{for(const t of ['receipt','marker','entry'])assert.equal((await c.query(`SELECT count(*)::int AS n FROM ${q}.${t}`)).rows[0].n,1);});
 }finally{await scratch?.dispose();await db.close();}
});

test('a membership revocation holding the row lock wins before synthetic capture',async()=>{
 const db=await setupDatabase();let scratch:Awaited<ReturnType<typeof createLiveAuthorizationScratch>>|undefined,blocker:any,pending:Promise<unknown>|undefined;
 try{scratch=await createLiveAuthorizationScratch(db.owner);const {q,schema}=scratch;await setup(db,q);
  const token=await issueMemberCapability(db.owner,schema,tenantAWriter,member,branchAId,'race',payload);
  blocker=await db.owner.connect();await blocker.query('BEGIN');await blocker.query(`UPDATE ${q}.authorization_member SET grants=ARRAY[]::text[] WHERE member_id=$1`,[member]);
  pending=invoke(db.pool,q,token,'race').then(()=>null,(error:unknown)=>error);
  const early=await Promise.race([pending,new Promise(resolve=>setTimeout(()=>resolve('waiting'),150))]);
  assert.equal(early,'waiting',`capture must wait for the member lock: ${String(early)}`);await blocker.query('COMMIT');blocker.release();blocker=undefined;
  const error=await pending;assert.ok(error instanceof Error);assert.match(error.message,/authorization denied/);assert.equal(await unused(db,q,token),false);
 }finally{if(blocker){await blocker.query('ROLLBACK');blocker.release();}await pending;await scratch?.dispose();await db.close();}
});

test('synthetic capture holds the live membership lock until its caller commits',async()=>{
 const db=await setupDatabase();let scratch:Awaited<ReturnType<typeof createLiveAuthorizationScratch>>|undefined,holder:any,changer:any;
 try{scratch=await createLiveAuthorizationScratch(db.owner);const {q,schema}=scratch;await setup(db,q);
  const token=await issueMemberCapability(db.owner,schema,tenantAWriter,member,branchAId,'capture-first',payload);
  holder=await db.pool.connect();await holder.query('BEGIN');
  await holder.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[tenantAWriter.tenantId,tenantAWriter.entityId]);
  assert.equal((await holder.query(`SELECT ${q}.member_capture($1,$2,$3,$4::jsonb) AS result`,[token,kind,'capture-first',JSON.stringify(payload)])).rows[0].result,'captured');
  changer=await db.owner.connect();await changer.query('BEGIN');await changer.query("SET LOCAL lock_timeout='100ms'");
  await assert.rejects(changer.query(`UPDATE ${q}.authorization_member SET disabled=true WHERE member_id=$1`,[member]),{code:'55P03'});
  await changer.query('ROLLBACK');changer.release();changer=undefined;await holder.query('COMMIT');holder.release();holder=undefined;
  await db.owner.query(`UPDATE ${q}.authorization_member SET disabled=true WHERE member_id=$1`,[member]);
 }finally{if(changer){await changer.query('ROLLBACK');changer.release();}if(holder){await holder.query('ROLLBACK');holder.release();}await scratch?.dispose();await db.close();}
});

test('synthetic member binding still permits whoever possesses the bearer token',async()=>{
 const db=await setupDatabase();let scratch:Awaited<ReturnType<typeof createLiveAuthorizationScratch>>|undefined;
 try{scratch=await createLiveAuthorizationScratch(db.owner);const {q,schema}=scratch;await setup(db,q);
  const token=await issueMemberCapability(db.owner,schema,tenantAWriter,member,branchAId,'bearer',payload);
  assert.equal((await invoke(db.pool,q,token,'bearer',tenantBWriter)).rows[0].result,'captured');
  // This expected behavior demonstrates lack of caller binding; it is not a
  // production-ready identity or bearer-theft defense.
 }finally{await scratch?.dispose();await db.close();}
});
