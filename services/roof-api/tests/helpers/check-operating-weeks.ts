import assert from 'node:assert/strict';
import {measures} from '../../src/operating-baselines/definitions.js';
import {setupDatabase} from './database.js';
import {warehouseFrom} from './warehouse.js';
import {branchAId,branchA2Id,branchBId} from './principals.js';
import {baselineExample} from './baseline-example.js';

export async function checkOperatingWeeks(key:string,entered:string,exited:string|null) {
  const db=await setupDatabase();
  try {
    const f=await warehouseFrom(db);
    try {
      const measure=measures.find(m=>m.key===key)!;
      assert.deepEqual([measure.from,measure.to],[entered,exited]);
      const fixture=await baselineExample(db,measure,true);
      const base=(branch:string)=>'/v1/branches/'+branch+'/operating-baselines/'+key;
      const url=(branch:string,day:string)=>base(branch)+'/weeks?day='+day;
      const res=await f.get(url(branchAId,'2025-02-07'));
      assert.equal(res.statusCode,200,res.body);
      const r=res.json();
      assert.deepEqual([r.branch,r.key,r.previous.day,r.selected.day,r.zone],[branchAId,key,'2025-01-31','2025-02-07','America/Chicago']);
      assert.equal(r.previous.cutoff,r.selected.start);
      assert.equal(r.selected.medianHours,fixture.hours);
      assert.deepEqual([r.previous.records,r.selected.records],[1,1]);
      assert.deepEqual([r.previous.repeatStays,r.selected.repeatStays],[exited?1:0,0]);
      if(exited)assert.equal(r.movement,null);
      else {
        assert.deepEqual(r.movement,{carried:0,entered:1,ended:1});
        const next=await f.get(url(branchAId,'2025-02-14'));
        assert.equal(next.statusCode,200,next.body);
        assert.deepEqual(next.json().movement,{carried:1,entered:0,ended:0});
        assert.equal(next.json().change.medianHours,168);
      }
      assert.deepEqual([r.previous.count,r.previous.medianHours,r.previous.longestHours],exited?[2,6,9]:[1,42,42]);
      assert.deepEqual(r.change,exited?{count:-1,percent:-50,medianHours:-2,longestHours:-5}:{count:0,percent:0,medianHours:24,longestHours:24});
      for(const period of [r.previous,r.selected]){
        const details=await f.get(base(branchAId)+'?day='+period.day);
        assert.equal(details.statusCode,200);
        assert.equal(details.json().count,period.count);
        assert.equal(details.json().medianHours,period.medianHours);
        assert.ok(details.json().items.every((i:{recordId:string})=>i.recordId===fixture.id));
      }
      const empty=await f.get(url(branchA2Id,r.day));
      assert.equal(empty.statusCode,200,empty.body);
      assert.deepEqual(empty.json().change,{count:0,percent:null,medianHours:null,longestHours:null});
      const spring=(await f.get(url(branchA2Id,'2025-03-12'))).json();
      assert.equal((Date.parse(spring.selected.cutoff)-Date.parse(spring.selected.start))/3600000,167);
      assert.equal(spring.selected.start,spring.previous.cutoff);
      const fall=(await f.get(url(branchA2Id,'2025-11-05'))).json();
      assert.equal((Date.parse(fall.selected.cutoff)-Date.parse(fall.selected.start))/3600000,169);
      assert.equal((await f.get(url(branchBId,r.day))).statusCode,403);
      assert.equal((await f.get(url(branchAId,r.day),'counter')).statusCode,403);
      assert.equal((await f.get(url(branchAId,'2099-12-15'))).statusCode,400);
      assert.equal((await f.get(url(branchAId,'2025-02-30'))).statusCode,400);
    } finally {await f.close();}
  } finally {await db.close();}
}
