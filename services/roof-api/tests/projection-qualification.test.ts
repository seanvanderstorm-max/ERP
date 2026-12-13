import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {setupDatabase} from './helpers/database.js';
import {ProjectionQualification} from './helpers/projection-qualification.js';
import {databaseEnvironment} from '../src/config.js';

const a={tenant:'synthetic-tenant-a',entity:'synthetic-entity-a',kind:'jobs'} as const;
const b={tenant:'synthetic-tenant-b',entity:'synthetic-entity-b',kind:'jobs'} as const;
const dst=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const receipt=(key:string,sourceId:string,n=1)=>({kind:'bulk-import-v1:jobs',key,response:{accepted:1,mappings:[{sourceId,destinationId:dst(n)}]}});
const countOnly=(key:string)=>({kind:'bulk-import-v1:jobs',key,response:{accepted:1}});

test('synthetic capture, backfill, rollback, scoped replay and restart remain auditable',async()=>{
 const db=await setupDatabase();let model:ProjectionQualification|undefined;let reconnect:Pool|undefined;
 try{
  model=await ProjectionQualification.create(db.owner);await model.addScope(a);await model.addScope(b);
  await model.seed(a,receipt('m','old-a'));await model.seed(a,countOnly('z'));await model.seed(b,receipt('m','other-tenant',2));
  await assert.rejects(model.backfill(a,1),/Capture not active/);await assert.rejects(model.capture(a,receipt('x','x')),/Capture not active/);await assert.rejects(model.audit(a),/Capture not active/);
  await model.activate(a);await assert.rejects(model.audit(a),/Projection incomplete/);
  await assert.rejects(model.backfill(a,1,true),/Injected transaction failure/);
  await assert.rejects(model.audit(a),/Projection incomplete/);
  assert.equal(await model.backfill(a,1),1);
  // This sorts before the persisted cursor, so only atomic live capture can
  // project it; a cursor-only backfill would silently miss it.
  assert.equal(await model.capture(a,receipt('a-early',' 001 ')),'captured');
  assert.equal(await model.capture(a,receipt('a-early',' 001 ')),'replayed');
  await assert.rejects(model.capture(a,receipt('a-early','changed')),/Receipt replay conflict/);
  await assert.rejects(model.capture(a,receipt('failed','failure'),true),/Injected transaction failure/);
  const absent=await db.owner.query(`SELECT count(*)::int n FROM "${model.schema}".receipt WHERE tenant=$1 AND entity=$2 AND entity_kind=$3 AND key='failed'`,[a.tenant,a.entity,a.kind]);assert.equal(absent.rows[0].n,0);
  assert.equal(await model.backfill(a,1),1);assert.equal(await model.backfill(a,1),0);
  const before=await model.audit(a);assert.equal(before.receipts,3);
  await assert.rejects(model.audit(b),/Capture not active/);await model.activate(b);assert.equal(await model.backfill(b,2),1);assert.equal((await model.audit(b)).receipts,1);
  // Destroy and recreate an actual pool/connection, retaining only schema name.
  reconnect=new Pool({connectionString:databaseEnvironment().migrationUrl});const resumed=await ProjectionQualification.reopen(reconnect,model.schema);
  assert.deepEqual(await resumed.audit(a),before);
  assert.equal(await resumed.capture(a,receipt('a-early',' 001 ')),'replayed');
  assert.equal((await resumed.audit(b)).receipts,1);
 }finally{await reconnect?.end();await model?.destroy();await db.close();}
});

test('synthetic audit rejects tampered entries and malformed historical receipts',async()=>{
 const db=await setupDatabase();let model:ProjectionQualification|undefined;
 try{
  model=await ProjectionQualification.create(db.owner);await model.addScope(a);await model.seed(a,receipt('one','exact'));await model.activate(a);await model.backfill(a,5);
  assert.equal((await model.audit(a)).receipts,1);
  await db.owner.query(`UPDATE "${model.schema}".entry SET source_id='altered' WHERE tenant=$1 AND entity=$2 AND entity_kind=$3`,[a.tenant,a.entity,a.kind]);
  await assert.rejects(model.audit(a),/Projection incomplete/);
  await assert.rejects(model.capture(a,receipt('one','exact')),/Projection conflict/);
  const s={tenant:'synthetic-malformed',entity:'synthetic',kind:'jobs'} as const;await model.addScope(s);
  await model.seed(s,{kind:'bulk-reviewed-jobs-v1',key:'bad',response:{accepted:1,mappings:[{sourceId:'broken',destinationId:'bad'}]}});await model.activate(s);
  await assert.rejects(model.backfill(s,1),{code:'SERVICE_UNAVAILABLE'});await assert.rejects(model.audit(s),/Projection incomplete/);
 }finally{await model?.destroy();await db.close();}
});
