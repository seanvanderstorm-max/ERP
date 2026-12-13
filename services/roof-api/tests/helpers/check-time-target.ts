import assert from 'node:assert/strict';
import {measures} from '../../src/operating-baselines/definitions.js';
import {setupDatabase} from './database.js';
import {warehouseFrom} from './warehouse.js';
import {branchAId,branchA2Id,branchBId} from './principals.js';
import {baselineExample} from './baseline-example.js';

export async function checkTimeTarget(key:string,from:string,to:string|null){
  const db=await setupDatabase();
  try {
    const f=await warehouseFrom(db);
    try {
      const m=measures.find(item=>item.key===key)!;
      assert.deepEqual([m.from,m.to],[from,to]);
      const fixture=await baselineExample(db,m,true);
      const base='/v1/branches/'+branchAId+'/operating-baselines/'+key;
      const url=base+'/time-target?day=2025-02-07&minutes=';
      const minutes=to?180:2520;
      const r=await f.get(url+minutes);
      assert.equal(r.statusCode,200,r.body);
      const data=r.json();
      assert.deepEqual([data.selected.day,data.previous.day,data.minutes,data.branch,data.key],['2025-02-07','2025-01-31',minutes,branchAId,key]);
      assert.deepEqual([data.previous.above,data.previous.within,data.previous.percent],to?[1,1,50]:[0,1,0]);
      assert.deepEqual([data.selected.above,data.selected.within,data.selected.percent],[1,0,100]);
      assert.deepEqual([data.previous.overRecords,data.previous.combinedExcessSeconds,data.previous.longestExcessSeconds],
        to?[1,21600,21600]:[0,0,0]);
      assert.deepEqual([data.selected.overRecords,data.selected.combinedExcessSeconds,data.selected.longestExcessSeconds],
        [1,(fixture.hours*60-minutes)*60,(fixture.hours*60-minutes)*60]);
      const [row]=data.items;
      assert.equal(row.recordId,fixture.id);
      assert.equal(row.elapsedSeconds,fixture.hours*3600);
      assert.equal(row.excessSeconds,(fixture.hours*60-minutes)*60);
      assert.equal(data.next,null);
      const detail=await f.get(base+'/records/'+row.recordId+'/stays/'+row.revision+'?day='+data.selected.day+'&observed='+encodeURIComponent(data.selected.cutoff));
      assert.equal(detail.statusCode,200,detail.body);
      assert.equal(detail.json().editions[0].state,from);
      if(['purchase_record','purchase_issue','material_receipt','delivery_case'].includes(m.source.record))
        assert.match(row.purchaseOrderNumber,/^PO-\d+$/);
      const prior=(await f.get(url+minutes+'&week=previous')).json();
      assert.equal(prior.items.length,to?1:0);
      if(to){assert.equal(prior.items[0].recordId,fixture.id);assert.equal(prior.items[0].excessSeconds,21600);}
      const exact=(await f.get(url+fixture.hours*60)).json();
      assert.equal(exact.selected.within,1);assert.equal(exact.items.length,0);
      const empty=(await f.get((url+minutes).replace(branchAId,branchA2Id))).json();
      assert.equal(empty.selected.total,0);assert.equal(empty.selected.percent,null);
      assert.equal(empty.selected.combinedExcessSeconds,null);assert.equal(empty.selected.longestExcessSeconds,null);
      assert.equal((await f.get((url+minutes).replace(branchAId,branchBId))).statusCode,403);
      assert.equal((await f.get(url+minutes,'counter')).statusCode,403);
      for(const input of ['-1','0.5','52560001','0&week=invalid','3&offset=-1'])
        assert.equal((await f.get(url+input)).statusCode,400,input);
      assert.equal((await f.get(url.replace('2025-02-07','2099-01-01')+'1')).statusCode,400);
      const pref=base+'/my-time-target',save=(minutes:number|null,expectedRevision:number)=>f.post(pref,{minutes,expectedRevision});
      const initial=(await f.get(pref)).json();assert.equal(initial.minutes,null);assert.equal(initial.revision,0);
      const saved=await save(minutes,0);assert.equal(saved.statusCode,200,saved.body);assert.equal(saved.json().revision,1);
      const register=base.slice(0,base.lastIndexOf('/'))+'/my-time-targets';
      const listed=await f.get(register);assert.equal(listed.statusCode,200,listed.body);
      assert.deepEqual(listed.json().items,[{key,minutes,revision:1,title:m.title,group:m.group}]);
      const weekly=await f.get(register+'?day=2025-02-07');assert.equal(weekly.statusCode,200,weekly.body);
      assert.equal(weekly.json().previousDay,data.previous.day);
      assert.deepEqual(weekly.json().items[0].previous,data.previous);
      assert.deepEqual(weekly.json().items[0].selected,data.selected);
      assert.deepEqual((await f.get(register+'?day=2025-02-07','reviewer')).json().items,[]);
      assert.equal((await f.get(register+'?day=2099-12-31')).statusCode,400);
      assert.deepEqual((await f.get(register+'?after='+key)).json().items,[]);
      assert.deepEqual((await f.get(register,'reviewer')).json().items,[]);
      assert.deepEqual((await f.get(register.replace(branchAId,branchA2Id))).json().items,[]);
      assert.equal((await save(minutes,0)).json().revision,1);
      assert.equal((await f.get(pref,'reviewer')).json().minutes,null);
      assert.equal((await f.get(pref.replace(branchAId,branchA2Id))).json().minutes,null);
      assert.equal((await f.post(pref,{minutes:1,expectedRevision:0},'counter')).statusCode,403);
      assert.equal((await save(minutes+1,0)).statusCode,409);
      const racing=await Promise.all([save(minutes+1,1),save(minutes+2,1)]);
      assert.deepEqual(racing.map(r=>r.statusCode).sort(),[200,409]);
      assert.equal((await save(null,2)).json().revision,3);
      assert.equal((await save(minutes,0)).statusCode,409);
      assert.equal((await f.get(pref)).json().minutes,null);
      assert.deepEqual((await f.get(register)).json().items,[]);
    }finally{await f.close();}
  }finally{await db.close();}
}
