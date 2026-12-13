import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {setupDatabase} from './helpers/database.js';
import {ProjectionQualification} from './helpers/projection-qualification.js';

const scope={tenant:'synthetic-a',entity:'company-a',kind:'customers'} as const;
const other={tenant:'synthetic-b',entity:'company-b',kind:'customers'} as const;
const receipt=(key:string)=>({kind:'bulk-import-v1:customers',key,response:{accepted:1}});

test('activation waits for an already-running historical writer before backfill',async()=>{
 const db=await setupDatabase();let model:ProjectionQualification|undefined,blocker:any;
 try{
  model=await ProjectionQualification.create(db.owner);await model.addScope(scope);
  const table=`"${model.schema}"`;blocker=await db.owner.connect();await blocker.query('BEGIN');
  await blocker.query(`SELECT * FROM ${table}.scope WHERE tenant=$1 AND entity=$2 AND kind=$3 FOR UPDATE`,[scope.tenant,scope.entity,scope.kind]);
  let activated=false;const pending=model.activate(scope).then(()=>{activated=true;});
  await new Promise(resolve=>setTimeout(resolve,75));assert.equal(activated,false,'activation must wait on the writer barrier');
  await blocker.query(`INSERT INTO ${table}.receipt VALUES($1,$2,$3,$4,$5,$6::jsonb)`,[scope.tenant,scope.entity,scope.kind,receipt('prior').kind,'prior',JSON.stringify(receipt('prior').response)]);
  await blocker.query('COMMIT');blocker.release();blocker=undefined;await pending;
  await assert.rejects(model.seed(scope,receipt('after')),/cannot be seeded after capture/);
  assert.equal(await model.backfill(scope,20),1);assert.equal((await model.audit(scope)).receipts,1);
 }finally{if(blocker){await blocker.query('ROLLBACK');blocker.release();}if(model)await model.destroy();await db.close();}
});

test('earlier-key live capture stays complete and a bypass cannot be certified',async()=>{
 const db=await setupDatabase();let model:ProjectionQualification|undefined;
 try{
  model=await ProjectionQualification.create(db.owner);await model.addScope(scope);await model.addScope(other);
  await model.seed(scope,receipt('z-last'));await model.activate(scope);await model.activate(other);
  assert.equal(await model.backfill(scope,20),1);
  assert.equal(await model.capture(scope,receipt('a-earlier')),'captured');
  assert.equal(await model.backfill(scope,20),0);
  assert.equal((await model.audit(scope)).receipts,2);
  assert.equal((await model.audit(other)).receipts,0);
  const table=`"${model.schema}"`;
  await db.owner.query(`INSERT INTO ${table}.receipt VALUES($1,$2,$3,$4,$5,$6::jsonb)`,[scope.tenant,scope.entity,scope.kind,receipt('b-bypass').kind,'b-bypass',JSON.stringify(receipt('b-bypass').response)]);
  await assert.rejects(model.audit(scope),/incomplete/i);
  assert.equal((await model.audit(other)).receipts,0,'other scope must remain isolated');
  const oversized={accepted:1,padding:'x'.repeat(512*1024)};
  const stored=await db.owner.query(`INSERT INTO ${table}.receipt VALUES($1,$2,$3,$4,$5,$6::jsonb) RETURNING response`,[other.tenant,other.entity,other.kind,receipt('oversize').kind,'oversize',JSON.stringify(oversized)]);
  const digest=createHash('sha256').update(JSON.stringify(stored.rows[0].response),'utf8').digest('hex');
  await db.owner.query(`INSERT INTO ${table}.marker VALUES($1,$2,$3,$4,$5,$6,0)`,[other.tenant,other.entity,other.kind,receipt('oversize').kind,'oversize',digest]);
  await assert.rejects(model.audit(other),/incomplete/i,'even a matching forged marker cannot certify an oversized receipt');
  await assert.rejects(ProjectionQualification.reopen(db.owner,'public'),/Invalid synthetic schema/);
 }finally{if(model)await model.destroy();await db.close();}
});

test('audit uses one snapshot even if a bypass changes a receipt mid-audit',async()=>{
 const db=await setupDatabase();let model:ProjectionQualification|undefined;
 try{
  model=await ProjectionQualification.create(db.owner);await model.addScope(scope);await model.activate(scope);
  await model.capture(scope,receipt('existing'));
  const table=`"${model.schema}"`,pool=db.owner as any,original=pool.connect.bind(pool),bypass=await original();let injected=false;
  pool.connect=async()=>{const client=await original(),query=client.query.bind(client);client.query=async(...args:any[])=>{
   const out=await query(...args);
   if(!injected&&typeof args[0]==='string'&&args[0].includes('SELECT kind,key,response,octet_length')){
    injected=true;client.query=query;
    await bypass.query(`UPDATE ${table}.receipt SET response=$1::jsonb WHERE tenant=$2 AND entity=$3 AND entity_kind=$4 AND kind=$5 AND key=$6`,[JSON.stringify({accepted:2}),scope.tenant,scope.entity,scope.kind,receipt('existing').kind,'existing']);
   }
   return out;
  };return client;};
  try{assert.equal((await model.audit(scope)).receipts,1);}finally{pool.connect=original;bypass.release();}
  assert.equal(injected,true);await assert.rejects(model.audit(scope),/incomplete/i);
 }finally{if(model)await model.destroy();await db.close();}
});
