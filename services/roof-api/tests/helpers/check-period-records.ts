import assert from 'node:assert/strict';
import {measures} from '../../src/operating-baselines/definitions.js';
import {setupDatabase} from './database.js';
import {warehouseFrom} from './warehouse.js';
import {branchAId,branchA2Id,branchBId} from './principals.js';
import {baselineExample} from './baseline-example.js';

export async function checkPeriodRecords(key:string,from:string,to:string|null){
  const db=await setupDatabase();
  try{
    const f=await warehouseFrom(db);
    try{
      const measure=measures.find(m=>m.key===key)!;
      assert.deepEqual([measure.from,measure.to],[from,to]);
      const fixture=await baselineExample(db,measure,true);
      const base='/v1/branches/'+branchAId+'/operating-baselines';
      assert.equal((await f.get(base)).json().measures.find((m:{key:string})=>m.key===key).periodRecords,true);
      const periods=base+'/'+key+'/target-history/periods',records=periods+'/records';
      const query='?day=2025-02-07&minutes=0&weeks=4';
      const comparison=await f.get(periods+query);
      assert.equal(comparison.statusCode,200,comparison.body);
      const counts=comparison.json();
      assert.equal(counts.both+counts.earlierOnly+counts.recentOnly,1);
      for(const [group,total] of [['both',counts.both],['earlier',counts.earlierOnly],['recent',counts.recentOnly]]){
        const suffix=query+'&group='+group;
        const list=await f.get(records+suffix);
        assert.equal(list.statusCode,200,list.body);
        const data=list.json();
        assert.deepEqual([data.total,data.items.length,data.next],[total,total,null]);
        const response=await f.get(records+'/'+fixture.id+suffix);
        if(!total){assert.equal(response.statusCode,404);continue;}
        assert.equal(response.statusCode,200,response.body);
        const row=data.items[0],detail=response.json();
        assert.equal(row.recordId,fixture.id);
        if(['purchase_record','purchase_issue','material_receipt','delivery_case'].includes(measure.source.record))assert.match(row.purchaseOrderNumber,/^PO-\d+$/);
        assert.equal(detail.items.length,8);
        assert.deepEqual([detail.items[0].day,detail.items.at(-1).day],['2025-02-07','2024-12-20']);
        let earlier=0,recent=0,late=0,traced=false;
        for(const w of detail.items){
          const independent=await f.get(base+'/'+key+'/time-target?day='+w.day+'&minutes=0');
          assert.equal(independent.statusCode,200,independent.body);
          const {selected}=independent.json();
          assert.deepEqual([w.total,w.above],[selected.total,selected.above]);
          if(w.above){if(w.earlier)earlier++;else recent++;late+=w.above;}
          if(!w.total)assert.equal(w.revision,null);
          if(w.total&&!traced){
            const trace=await f.get(base+'/'+key+'/records/'+fixture.id+'/stays/'+w.revision+'?day='+w.day+'&observed='+encodeURIComponent(w.observed));
            assert.equal(trace.statusCode,200,trace.body);assert.equal(trace.json().editions[0].state,from);traced=true;
          }
        }
        assert.ok(traced);assert.deepEqual([row.weeksOver,row.earlierWeeks,row.recentWeeks,row.lateObservations],[earlier+recent,earlier,recent,late]);
        assert.deepEqual((await f.get(records+suffix+'&after='+row.weeksOver+'_'+fixture.id)).json().items,[]);
        for(const url of [records+suffix,records+'/'+fixture.id+suffix]){
          assert.equal((await f.get(url,'counter')).statusCode,403);
          assert.equal((await f.get(url.replace(branchAId,branchBId))).statusCode,403);
        }
        assert.equal((await f.get(records+'/'+fixture.id+suffix.replace('weeks=4','weeks=5'))).statusCode,400);
        assert.equal((await f.get((records+'/'+fixture.id+suffix).replace(branchAId,branchA2Id))).statusCode,404);
      }
      for(const url of [records+query,records+query+'&group=invalid',records+query+'&group=both&after=invalid'])
        assert.equal((await f.get(url)).statusCode,400,url);
    }finally{await f.close();}
  }finally{await db.close();}
}
