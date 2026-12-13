import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,tenantAOtherEntity,tenantBId,entityBId} from './helpers/principals.js';
import {withScope} from '../src/db/scope.js';
import {tenantIsolationCoverage} from '../src/db/tenant-isolation-readiness.js';
import {createApp} from '../src/http/app.js';

test('transaction-local RLS survives pooled connection reuse and rollback',async()=>{
  const db=await setupDatabase();
  try{
    const id=randomUUID();
    await withScope(db.pool,tenantAWriter,c=>c.query('INSERT INTO roof_ops.customer(tenant_id,entity_id,id,display_name) VALUES($1,$2,$3,$4)',[tenantAWriter.tenantId,tenantAWriter.entityId,id,'Synthetic A']));
    assert.equal((await withScope(db.pool,tenantAWriter,c=>c.query('SELECT id FROM roof_ops.customer'))).rowCount,1);
    assert.equal((await withScope(db.pool,tenantBWriter,c=>c.query('SELECT id FROM roof_ops.customer'))).rowCount,0);
    assert.equal((await withScope(db.pool,tenantAOtherEntity,c=>c.query('SELECT id FROM roof_ops.customer'))).rowCount,0);
    await assert.rejects(withScope(db.pool,tenantAWriter,c=>c.query('INSERT INTO roof_ops.customer(tenant_id,entity_id,id,display_name) VALUES($1,$2,$3,$4)',[tenantAWriter.tenantId,tenantAOtherEntity.entityId,randomUUID(),'Wrong entity'])),/row-level security/);
    assert.equal((await db.pool.query('SELECT id FROM roof_ops.customer')).rowCount,0);
    await assert.rejects(withScope(db.pool,tenantAWriter,c=>c.query('INSERT INTO roof_ops.customer(tenant_id,entity_id,id,display_name) VALUES($1,$2,$3,$4)',[tenantBId,entityBId,randomUUID(),'Denied'])),/row-level security/);
    await assert.rejects(withScope(db.pool,tenantAWriter,async c=>{await c.query('UPDATE roof_ops.customer SET display_name=$1',['Rollback']);throw Error('Injected failure');}),/Injected/);
    assert.equal((await withScope(db.pool,tenantAWriter,c=>c.query('SELECT display_name FROM roof_ops.customer'))).rows[0].display_name,'Synthetic A');
    await assert.rejects(withScope(db.pool,tenantAWriter,c=>c.query('UPDATE roof_ops.audit_event SET action=$1',['tamper'])),/permission denied/);
    await assert.rejects(withScope(db.pool,tenantAWriter,c=>c.query('DELETE FROM roof_ops.audit_event')),/permission denied/);
  }finally{await db.close();}
});

test('readiness fails closed for any new tenant-owned table without forced tenant RLS',async()=>{
  const db=await setupDatabase();
  try{
    const baseline=await tenantIsolationCoverage(db.pool);
    assert.equal(baseline.ready,true,'Uncovered existing tenant tables: '+baseline.uncovered.join(', '));
    await db.owner.query('CREATE TABLE roof_ops.p11_tenant_scope_probe(tenant_id uuid NOT NULL,token_hash text NOT NULL)');
    assert.equal((await tenantIsolationCoverage(db.pool)).ready,false);
    await db.owner.query('ALTER TABLE roof_ops.p11_tenant_scope_probe ENABLE ROW LEVEL SECURITY');
    await db.owner.query('ALTER TABLE roof_ops.p11_tenant_scope_probe FORCE ROW LEVEL SECURITY');
    await db.owner.query('CREATE POLICY p11_scope_probe ON roof_ops.p11_tenant_scope_probe USING (true) WITH CHECK (true)');
    assert.equal((await tenantIsolationCoverage(db.pool)).ready,false,'A policy without tenant scope must not qualify');
    await db.owner.query('DROP POLICY p11_scope_probe ON roof_ops.p11_tenant_scope_probe');
    await db.owner.query("CREATE POLICY p11_scope_probe ON roof_ops.p11_tenant_scope_probe USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid)");
    assert.equal((await tenantIsolationCoverage(db.pool)).ready,true);
    await db.owner.query('DROP POLICY p11_scope_probe ON roof_ops.p11_tenant_scope_probe');
    await db.owner.query("CREATE POLICY p11_scope_probe ON roof_ops.p11_tenant_scope_probe USING ((tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid) OR true) WITH CHECK ((tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid) OR true)");
    assert.equal((await tenantIsolationCoverage(db.pool)).ready,false,'A tautological OR must not qualify as tenant isolation');
    await db.owner.query('DROP POLICY p11_scope_probe ON roof_ops.p11_tenant_scope_probe');
    await db.owner.query("CREATE POLICY p11_scope_probe ON roof_ops.p11_tenant_scope_probe USING (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid) WITH CHECK (tenant_id=nullif(current_setting('app.tenant_id',true),'')::uuid)");
    assert.equal((await tenantIsolationCoverage(db.pool)).ready,true);
    await db.owner.query("CREATE POLICY p11_lookalike_capability ON roof_ops.p11_tenant_scope_probe FOR SELECT USING (token_hash=nullif(current_setting('app.delivery_token_hash',true),''))");
    assert.equal((await tenantIsolationCoverage(db.pool)).ready,false,'The delivery capability exception must not apply to another table');
    await db.owner.query('DROP POLICY p11_lookalike_capability ON roof_ops.p11_tenant_scope_probe');
    assert.equal((await tenantIsolationCoverage(db.pool)).ready,true);
    await db.owner.query('CREATE POLICY p11_unscoped_probe ON roof_ops.p11_tenant_scope_probe USING (true) WITH CHECK (true)');
    assert.equal((await tenantIsolationCoverage(db.pool)).ready,false,'An unscoped permissive policy must not bypass tenant isolation');
    await db.owner.query('DROP POLICY p11_unscoped_probe ON roof_ops.p11_tenant_scope_probe');
    assert.equal((await tenantIsolationCoverage(db.pool)).ready,true);
    await db.owner.query('ALTER TABLE roof_ops.p11_tenant_scope_probe DISABLE ROW LEVEL SECURITY');
    assert.equal((await tenantIsolationCoverage(db.pool)).ready,false);
  }finally{
    await db.owner.query('DROP TABLE IF EXISTS roof_ops.p11_tenant_scope_probe');
    await db.close();
  }
});

test('public readiness endpoint returns unavailable when tenant isolation coverage regresses',async()=>{
  const db=await setupDatabase(),app=createApp({pool:db.pool,authenticate:async()=>tenantAWriter});
  try{
    assert.equal((await app.inject({method:'GET',url:'/ready'})).statusCode,200);
    await db.owner.query('CREATE TABLE roof_ops.p11_ready_probe(tenant_id uuid NOT NULL)');
    assert.deepEqual(await app.inject({method:'GET',url:'/ready'}).then(r=>({status:r.statusCode,body:r.json()})),{status:503,body:{status:'not-ready'}});
    await db.owner.query('DROP TABLE roof_ops.p11_ready_probe');
    assert.equal((await app.inject({method:'GET',url:'/ready'})).statusCode,200);
  }finally{
    await db.owner.query('DROP TABLE IF EXISTS roof_ops.p11_ready_probe');
    await app.close();
    await db.close();
  }
});
