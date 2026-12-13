import assert from 'node:assert/strict';
import {measures} from '../../src/operating-baselines/definitions.js';
import {setupDatabase} from './database.js';
import {warehouseFrom} from './warehouse.js';
import {branchAId,branchA2Id,branchBId} from './principals.js';
import {baselineExample} from './baseline-example.js';

type Visit={recordId:string;revision:number;elapsedSeconds:number;excessSeconds:number;purchaseOrderNumber?:string};
export async function checkWeekOutcomes(key:string,from:string,to:string|null){
  const db=await setupDatabase();
  try{
    const f=await warehouseFrom(db);
    try{
      const measure=measures.find(m=>m.key===key)!;
      assert.deepEqual([measure.from,measure.to],[from,to]);
      const fixture=await baselineExample(db,measure,true);
      const base='/v1/branches/'+branchAId+'/operating-baselines';
      const catalog=(await f.get(base)).json().measures;
      assert.equal(catalog.find((m:{key:string})=>m.key===key).outcomes,true);
      const url=base+'/'+key+'/time-target?day=2025-02-07&minutes=';
      const minutes=to?180:2520;
      for(const week of ['selected','previous']){
        const path=url+minutes+'&week='+week;
        const legacy=await f.get(path);assert.equal(legacy.statusCode,200,legacy.body);
        const reference=legacy.json();
        const all=await f.get(path+'&outcome=all');assert.equal(all.statusCode,200,all.body);
        const report=all.json(),visits:Visit[]=report.items;
        const period=report[week];
        assert.deepEqual([report.matched,visits.length,report.next],[period.total,period.total,null]);
        assert.deepEqual(visits.map(v=>v.elapsedSeconds),week==='selected'?[fixture.hours*3600]:to?[32400,10800]:[151200]);
        assert.equal(new Set(visits.map(v=>v.recordId+'-'+v.revision)).size,visits.length);
        for(const outcome of ['within','over']){
          const response=await f.get(path+'&outcome='+outcome);assert.equal(response.statusCode,200,response.body);
          const result=response.json();
          assert.deepEqual([result.previous,result.selected],[reference.previous,reference.selected]);
          const subset=visits.filter(row=>(row.elapsedSeconds>minutes*60)===(outcome==='over'));
          assert.deepEqual(result.items,subset);
          assert.equal(result.matched,subset.length);
          if(outcome==='over')assert.deepEqual(result.items,reference.items);
        }
        for(const visit of visits){
          assert.equal(visit.recordId,fixture.id);
          assert.equal(visit.excessSeconds,Math.max(0,visit.elapsedSeconds-minutes*60));
          if(['purchase_record','purchase_issue','material_receipt','delivery_case'].includes(measure.source.record))assert.match(visit.purchaseOrderNumber!,/^PO-\d+$/);
          const trace=await f.get(base+'/'+key+'/records/'+visit.recordId+'/stays/'+visit.revision+'?day='+period.day+'&observed='+encodeURIComponent(period.cutoff));
          assert.equal(trace.statusCode,200,trace.body);
          assert.deepEqual([trace.json().editions[0].state,trace.json().editions[0].revision],[from,visit.revision]);
        }
      }
      const exact=url+fixture.hours*60+'&outcome=within';
      const onTime=await f.get(exact);assert.equal(onTime.statusCode,200,onTime.body);
      assert.deepEqual([onTime.json().matched,onTime.json().selected.above,onTime.json().items[0].recordId,onTime.json().items[0].excessSeconds],[1,0,fixture.id,0]);
      assert.equal((await f.get(exact,'counter')).statusCode,403);
      assert.equal((await f.get(exact.replace(branchAId,branchBId))).statusCode,403);
      const empty=(await f.get(exact.replace(branchAId,branchA2Id))).json();
      assert.deepEqual([empty.matched,empty.items,empty.next],[0,[],null]);
      assert.equal((await f.get(url+minutes+'&outcome=other')).statusCode,400);
      const unavailable=catalog.find((m:{outcomes:boolean})=>!m.outcomes);
      if(unavailable)assert.equal((await f.get(exact.replace('/'+key+'/', '/'+unavailable.key+'/'))).statusCode,404);
    }finally{await f.close();}
  }finally{await db.close();}
}
