import assert from 'node:assert/strict';
import {measures} from '../../src/operating-baselines/definitions.js';
import {setupDatabase} from './database.js';
import {warehouseFrom} from './warehouse.js';
import {branchAId,branchA2Id,branchBId} from './principals.js';
import {baselineExample} from './baseline-example.js';

type Visit={recordId:string;revision:number;elapsedSeconds:number;excessSeconds:number;purchaseOrderNumber?:string};
export async function checkWeeklyRecordSummary(key:string,from:string,to:string|null){
  const db=await setupDatabase();
  try{
    const f=await warehouseFrom(db);
    try{
      const m=measures.find(m=>m.key===key)!;assert.deepEqual([m.from,m.to],[from,to]);
      const fixture=await baselineExample(db,m,true);
      const base='/v1/branches/'+branchAId+'/operating-baselines';
      const catalog=(await f.get(base)).json().measures;
      assert.ok(catalog.find((item:{key:string})=>item.key===key).recordSummary);
      const target=base+'/'+key+'/time-target',records=target+'/records';
      const query='?day=2025-02-07&minutes='+(to?180:2520);
      for(const week of ['selected','previous']){
        for(const outcome of ['all','within','over']){
          const suffix=query+'&week='+week+'&outcome='+outcome;
          const independent=await f.get(target+suffix);assert.equal(independent.statusCode,200,independent.body);
          const source=independent.json(),visits:Visit[]=source.items;
          const list=await f.get(records+suffix);assert.equal(list.statusCode,200,list.body);
          const page=list.json();
          assert.deepEqual([page.visits,page.records,page.next,page.ending,page.cutoff],[visits.length,new Set(visits.map(v=>v.recordId)).size,null,source[week].day,source[week].cutoff]);
          const details=await f.get(records+'/'+fixture.id+suffix);
          if(!visits.length){assert.equal(details.statusCode,404);continue;}
          assert.equal(details.statusCode,200,details.body);
          assert.deepEqual(details.json().items,visits);
          const r=page.items[0];
          assert.deepEqual([r.recordId,r.visits,r.over,r.excessSeconds,r.longestSeconds],[fixture.id,visits.length,visits.filter(v=>v.excessSeconds>0).length,visits.reduce((a,v)=>a+v.excessSeconds,0),Math.max(...visits.map(v=>v.elapsedSeconds))]);
          assert.equal(r.purchaseOrderNumber,visits[0]!.purchaseOrderNumber);
          for(const v of visits){
            const trace=await f.get(base+'/'+key+'/records/'+fixture.id+'/stays/'+v.revision+'?day='+page.ending+'&observed='+encodeURIComponent(page.cutoff));
            assert.equal(trace.statusCode,200,trace.body);assert.equal(trace.json().editions[0].revision,v.revision);
          }
        }
      }
      const suffix=query+'&week=selected&outcome=all';
      for(const path of [records+suffix,records+'/'+fixture.id+suffix]){
        assert.equal((await f.get(path,'counter')).statusCode,403);
        assert.equal((await f.get(path.replace(branchAId,branchBId))).statusCode,403);
        assert.equal((await f.get(path+'&offset=-1')).statusCode,400);
      }
      assert.equal((await f.get((records+'/'+fixture.id+suffix).replace(branchAId,branchA2Id))).statusCode,404);
      const empty=(await f.get((records+suffix).replace(branchAId,branchA2Id))).json();
      assert.deepEqual([empty.records,empty.visits,empty.items],[0,0,[]]);
      assert.equal((await f.get(records+suffix.replace('outcome=all','outcome=invalid'))).statusCode,400);
      assert.equal((await f.get(records+'/'+fixture.id+suffix+'&offset=50')).json().next,null);
      const unavailable=catalog.find((item:{recordSummary:boolean})=>!item.recordSummary);
      if(unavailable)assert.equal((await f.get((records+suffix).replace('/'+key+'/','/'+unavailable.key+'/'))).statusCode,404);
    }finally{await f.close();}
  }finally{await db.close();}
}
