import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import type {Measure} from '../../src/operating-baselines/definitions.js';
import {withScope} from '../../src/db/scope.js';
import {proposalHash} from '../../src/proposals/presentation.js';
import {tenantAWriter,branchAId} from './principals.js';
import {seedBaselineParent} from './baseline-parent.js';

// Called with setupDatabase's explicitly marked disposable test database.
export async function baselineExample(db:{pool:Pool;owner:Pool}, measure:Measure, includePreviousWeek=false) {
  const {source:s}=measure;
  await seedBaselineParent(db,measure.key.split('-')[0]!);
  return withScope(db.owner,tenantAWriter,async c=>{
    const values = s.kind?[branchAId,s.kind]:[branchAId];
    const row=(await c.query(`SELECT id FROM roof_ops.${s.record} WHERE branch_id=$1 ${s.kind?'AND kind=$2':''} ORDER BY id LIMIT 1`,values)).rows[0];
    assert.ok(row,'Native fixture did not create a business record');
    const history='roof_ops.'+s.history;
    const snap=s.inspectionHistory?'after_snapshot':'snapshot';
    const rev=s.inspectionHistory?"(after_snapshot->>'revision')::int":'number';
    const parent=(await c.query(`SELECT ${snap} AS snapshot, ${rev} AS revision,action FROM ${history} WHERE ${s.foreignKey}=$1 ORDER BY ${rev} DESC LIMIT 1`,[row.id])).rows[0];
    assert.ok(parent,'Native record has no retained edition');
    // Move the native setup into a pre-period, then install a dated measurement example.
    await c.query(`UPDATE ${history} SET created_at='2025-01-01T00:00:00Z'::timestamptz + ${rev} * interval '1 second' WHERE ${s.foreignKey}=$1`,[row.id]);
    const alternate = parent.snapshot.state===measure.from?(measure.to??(measure.from==='draft'?'in_review':'draft')):parent.snapshot.state;
    let revision=Number(parent.revision);
    const previousWeek=measure.to?[
      [measure.from,'2025-01-27T12:00:00Z'],[measure.to,'2025-01-27T15:00:00Z'],
      [measure.from,'2025-01-29T12:00:00Z'],[measure.to,'2025-01-29T21:00:00Z']
    ]:[[measure.from,'2025-01-30T12:00:00Z'],[measure.from,'2025-01-31T12:00:00Z']];
    const setup=includePreviousWeek?[[alternate,'2025-01-24T10:00:00Z'],...previousWeek,[alternate,'2025-02-03T10:00:00Z']]:[[alternate,'2025-01-30T10:00:00Z']];
    for(const [state,time] of [...setup,[measure.from,'2025-02-05T12:00:00Z'],[measure.from,'2025-02-05T13:00:00Z'],
      ...(measure.to?[[measure.to,'2025-02-05T16:00:00Z']]:[])]) {
      revision++;
      const snapshot={...parent.snapshot,state,revision};
      if(s.inspectionHistory){
        await c.query(`INSERT INTO ${history}(tenant_id,entity_id,id,inspection_id,action,reason,actor,request_id,after_snapshot,created_at)
          VALUES($1,$2,$3,$4,'update','Synthetic dated measurement','test',$5,$6,$7)`,
          [tenantAWriter.tenantId,tenantAWriter.entityId,randomUUID(),row.id,randomUUID(),snapshot,time]);
      }else{
        await c.query(`INSERT INTO ${history}(tenant_id,entity_id,id,${s.foreignKey},number,action,reason,actor,request_id,snapshot,snapshot_sha256,created_at)
          VALUES($1,$2,$3,$4,$5,$6,'Synthetic dated measurement','test',$7,$8,$9,$10)`,
          [tenantAWriter.tenantId,tenantAWriter.entityId,randomUUID(),row.id,revision,parent.action,randomUUID(),snapshot,proposalHash(snapshot),time]);
      }
    }
    return {id:String(row.id),hours:measure.to?4:66}; // Feb 8 00:00 Central is 66 hours after Feb 5 12:00 UTC.
  });
}
