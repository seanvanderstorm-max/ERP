import assert from 'node:assert/strict';
import {measures} from '../../src/operating-baselines/definitions.js';
import {setupDatabase} from './database.js';
import {warehouseFrom} from './warehouse.js';
import {branchAId,branchA2Id,branchBId} from './principals.js';
import {baselineExample} from './baseline-example.js';

export async function checkWeekStays(key:string,from:string,to:string|null){
  const db=await setupDatabase();
  try{
    const f=await warehouseFrom(db);
    try{
      const measure=measures.find(m=>m.key===key)!;
      assert.deepEqual([measure.from,measure.to],[from,to]);
      const fixture=await baselineExample(db,measure,true);
      const base='/v1/branches/'+branchAId+'/operating-baselines';
      assert.equal((await f.get(base)).json().measures.find((m:{key:string})=>m.key===key).weekStays,true);
      const minutes=to?180:2520;
      const periods=base+'/'+key+'/target-history/periods',query='?day=2025-02-07&weeks=4&minutes='+minutes;
      const counts=(await f.get(periods+query)).json();
      const group=counts.both?'both':'recent',suffix=query+'&group='+group;
      const record=periods+'/records/'+fixture.id;
      const result=await f.get(record+suffix);
      assert.equal(result.statusCode,200,result.body);
      for(const week of result.json().items){
        const url=record+'/weeks/'+week.day+suffix;
        const res=await f.get(url);assert.equal(res.statusCode,200,res.body);
        const evidence=res.json(),rows=evidence.items;
        assert.deepEqual([evidence.recordId,evidence.week,evidence.total,evidence.above,evidence.observed,evidence.next],[fixture.id,week.day,week.total,week.above,week.observed,null]);
        assert.equal(rows.length,week.total);assert.equal(rows.filter((r:{above:boolean})=>r.above).length,week.above);
        const revisions=rows.map((r:{revision:number})=>r.revision);
        assert.deepEqual(revisions,[...new Set<number>(revisions)].sort((a,b)=>a-b));
        for(const item of rows){
          assert.equal(item.elapsedSeconds,(Date.parse(item.measuredUntil)-Date.parse(item.entered))/1000);
          assert.equal(item.excessSeconds,Math.max(0,item.elapsedSeconds-minutes*60));
          assert.equal(item.above,item.elapsedSeconds>minutes*60);
          if(!to){assert.equal(item.closingRevision,null);assert.equal(Date.parse(item.measuredUntil),Date.parse(week.observed));}
          const trace=await f.get(base+'/'+key+'/records/'+fixture.id+'/stays/'+item.revision+'?day='+week.day+'&observed='+encodeURIComponent(week.observed));
          assert.equal(trace.statusCode,200,trace.body);
          const editions=trace.json().editions;
          assert.deepEqual([editions[0].state,editions[0].revision],[from,item.revision]);
          if(to)assert.deepEqual([editions.at(-1).state,editions.at(-1).revision],[to,item.closingRevision]);
        }
        if(week.day==='2025-01-31'){
          assert.deepEqual(rows.map((r:{elapsedSeconds:number})=>r.elapsedSeconds),to?[10800,32400]:[151200]);
          assert.equal(rows[0].above,false);
          assert.deepEqual((await f.get(url+'&afterRevision='+rows[0].revision)).json().items,rows.slice(1));
        }
      }
      const single=record+'/weeks/2025-02-07'+suffix;
      assert.equal((await f.get(single,'counter')).statusCode,403);
      assert.equal((await f.get(single.replace(branchAId,branchBId))).statusCode,403);
      assert.equal((await f.get(single.replace(branchAId,branchA2Id))).statusCode,404);
      assert.equal((await f.get(record+'/weeks/2025-02-07'+query+'&group=earlier')).statusCode,404);
      for(const u of [record+'/weeks/2025-02-06'+suffix,record+'/weeks/2025-02-30'+suffix,single+'&afterRevision=0',single+'&afterRevision=2147483648'])
        assert.equal((await f.get(u)).statusCode,400,u);
    }finally{await f.close();}
  }finally{await db.close();}
}
