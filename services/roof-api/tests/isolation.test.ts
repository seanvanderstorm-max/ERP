import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantBWriter,tenantAOtherEntity,tenantBId,entityBId} from './helpers/principals.js';
import {withScope} from '../src/db/scope.js';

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
