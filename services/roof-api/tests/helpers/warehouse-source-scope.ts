import assert from 'node:assert/strict';
import type {V} from '../../src/claims/amendment-base.js';
import {withScope} from '../../src/db/scope.js';
import {branchAId} from './principals.js';
import {ops,type warehouse} from './warehouse.js';

export async function assertPayableStockScope(f:Awaited<ReturnType<typeof warehouse>>,record:V,billId:string){
  const source='/v1/payables/'+billId,detail=ops+'/'+record.recordId;
  assert.equal((await f.get(source,'reviewer')).statusCode,200);
  assert.equal((await f.get(detail,'reviewer')).json().latest.sha256,record.sha256);
  await withScope(f.db.owner,f.reviewer,c=>c.query('UPDATE roof_ops.identity_member SET branch_ids=$2 WHERE id=$1',[f.reviewer.subject,[branchAId]]));
  assert.equal((await f.get(source,'reviewer')).statusCode,403);
  assert.equal((await f.get(detail,'reviewer')).statusCode,404);
  const page=(await f.get(ops+'?action='+record.operation,'reviewer')).json();assert.deepEqual(page.items,[]);
  assert.equal((await f.get(detail)).json().latest.sha256,record.sha256);
}
