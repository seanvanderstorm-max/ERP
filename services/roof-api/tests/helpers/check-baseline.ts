import assert from 'node:assert/strict';
import {withScope} from '../../src/db/scope.js';
import {setupDatabase} from './database.js';
import {warehouseFrom} from './warehouse.js';
import {branchAId,branchA2Id,branchBId} from './principals.js';
import {baselineExample} from './baseline-example.js';
import {measures} from '../../src/operating-baselines/definitions.js';

export async function checkBaseline(key:string,expected:{from:string;to:string|null;title:string}) {
  const db=await setupDatabase();
  try {
    const f=await warehouseFrom(db);
    try {
      const m=measures.find(item=>item.key===key)!;
      assert.deepEqual({from:m.from,to:m.to,title:m.title},expected);
      const fixture=await baselineExample(db,m);
      const path=(branch:string)=>'/v1/branches/'+branch+'/operating-baselines';
      const url=(branch:string,day:string)=>path(branch)+'/'+key+'?day='+day;
      const result=await f.get(url(branchAId,'2025-02-07'));
      assert.equal(result.statusCode,200,result.body);
      const data=result.json();
      assert.equal(data.count,1);assert.equal(data.medianHours,fixture.hours);assert.equal(data.longestHours,fixture.hours);
      assert.equal(data.items[0].recordId,fixture.id);assert.equal(new Date(data.items[0].entered).toISOString(),'2025-02-05T12:00:00.000Z');
      if(['purchase_record','purchase_issue','material_receipt','delivery_case'].includes(m.source.record)){
        const expected=await withScope(db.owner,f.admin,c=>c.query('SELECT number FROM roof_ops.purchase_order_number'));
        assert.equal(expected.rows.length,1,'The journey contains one numbered native purchase order');
        assert.equal(data.items[0].purchaseOrderNumber,'PO-'+String(expected.rows[0].number).padStart(6,'0'));
      }
      assert.equal(data.items[0].endRevision===null,m.to===null);
      const row=data.items[0];
      const trace=path(branchAId)+'/'+key+'/records/'+row.recordId+'/stays/';
      const observed='?day=2025-02-07&observed='+encodeURIComponent(data.observed);
      const proof=await f.get(trace+row.revision+observed);
      assert.equal(proof.statusCode,200,proof.body);
      const editions=proof.json().editions;
      assert.deepEqual(editions.map((e:any)=>e.state),m.to?[m.from,m.from,m.to]:[m.from,m.from]);
      assert.deepEqual(editions.map((e:any)=>e.revision),editions.map((_:any,i:number)=>row.revision+i));
      assert.equal(proof.json().next,null);
      assert.equal((await f.get(trace+(row.revision+1)+observed)).statusCode,404);
      assert.equal((await f.get(trace.replace(branchAId,branchA2Id)+row.revision+observed)).statusCode,404);
      assert.equal((await f.get(trace+row.revision+observed,'counter')).statusCode,403);
      const earlier=await f.get(url(branchAId,'2024-12-30'));assert.equal(earlier.statusCode,200);
      assert.equal(earlier.json().count,0);
      const other=await f.get(url(branchA2Id,'2025-02-07'));assert.equal(other.statusCode,200);assert.equal(other.json().count,0);
      assert.equal((await f.get(url(branchBId,'2025-02-07'))).statusCode,403);
      assert.equal((await f.get(url(branchAId,'2025-02-07'),'counter')).statusCode,403);
      assert.equal((await f.get(url(branchAId,'2025-02-31'))).statusCode,400);
    } finally {await f.close();}
  } finally {await db.close();}
}

