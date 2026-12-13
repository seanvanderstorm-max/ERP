import assert from 'node:assert/strict';
import {measures} from '../../src/operating-baselines/definitions.js';
import {setupDatabase} from './database.js';
import {warehouseFrom} from './warehouse.js';
import {branchAId,branchA2Id,branchBId} from './principals.js';
import {baselineExample} from './baseline-example.js';

export async function checkTargetHistory(key:string,from:string,to:string|null){
  const db=await setupDatabase();
  try{
    const f=await warehouseFrom(db);
    try{
      const m=measures.find(item=>item.key===key)!;
      assert.deepEqual([m.from,m.to],[from,to]);
      await baselineExample(db,m,true);
      const base='/v1/branches/'+branchAId+'/operating-baselines';
      assert.ok((await f.get(base)).json().measures.find((item:{key:string})=>item.key===key)?.targetHistory);
      const minutes=to?180:2520;
      const path=base+'/'+key+'/target-history?day=2025-02-07&minutes='+minutes+'&weeks=';
      const response=await f.get(path+'13');
      assert.equal(response.statusCode,200,response.body);
      const history=response.json();
      assert.equal(history.kind,to?'completed':'open');
      assert.equal(history.items.length,13);assert.equal(history.items[0].day,'2024-11-15');
      assert.equal(history.items[12].day,'2025-02-07');
      for(const w of history.items){
        const one=await f.get(base+'/'+key+'/time-target?day='+w.day+'&minutes='+minutes);
        assert.equal(one.statusCode,200,one.body);
        const detail=one.json().selected;
        assert.deepEqual(w,{day:detail.day,total:detail.total,above:detail.above,overRecords:detail.overRecords});
      }
      const repeatUrl=base+'/'+key+'/target-history/recurring?day=2025-02-07&minutes=0&weeks=13';
      const zeroResponse=await f.get(path.replace('minutes='+minutes,'minutes=0')+'13');
      const sourceWeeks=zeroResponse.json().items.filter((w:{above:number})=>w.above>0);
      assert.ok(sourceWeeks.length>=2);
      const records=await f.get(repeatUrl);assert.equal(records.statusCode,200,records.body);
      const register=records.json(),record=register.items[0];
      assert.deepEqual([register.total,register.next,record.weeksOver,record.firstWeek,record.lastWeek],
        [1,null,sourceWeeks.length,sourceWeeks[0].day,sourceWeeks.at(-1).day]);
      assert.equal(record.observationsOver,sourceWeeks.reduce((n:number,w:{above:number})=>n+w.above,0));
      const trace=await f.get(base+'/'+key+'/records/'+record.recordId+'/stays/'+record.revision+'?day='+record.lastWeek+'&observed='+encodeURIComponent(record.observed));
      assert.equal(trace.statusCode,200,trace.body);assert.equal(trace.json().editions[0].state,from);
      if(['purchase_record','purchase_issue','material_receipt','delivery_case'].includes(m.source.record))assert.match(record.purchaseOrderNumber,/^PO-\d+$/);
      assert.deepEqual((await f.get(repeatUrl+'&offset=25')).json().items,[]);
      assert.equal((await f.get(repeatUrl+'&offset=-1')).statusCode,400);
      assert.equal((await f.get(repeatUrl,'counter')).statusCode,403);
      assert.equal((await f.get(repeatUrl.replace(branchAId,branchBId))).statusCode,403);
      assert.equal((await f.get(repeatUrl.replace(branchAId,branchA2Id))).json().total,0);

      const periodsPath=base+'/'+key+'/target-history/periods?day=2025-02-07&minutes='+minutes+'&weeks=';
      for(const length of [4,8,13]){
        const periods=await f.get(periodsPath+length);assert.equal(periods.statusCode,200,periods.body);
        const p=periods.json();
        const earlier=(await f.get(path.replace('2025-02-07',p.previous.lastDay)+length)).json();
        const recent=(await f.get(path+length)).json();
        for(const [group,independent] of [[p.previous,earlier],[p.recent,recent]]){
          assert.deepEqual([group.total,group.above,group.percent,group.overRecords],[independent.total,independent.above,independent.percent,independent.distinctRecordsOver]);
          assert.equal(Date.parse(group.lastDay)-Date.parse(group.firstDay),(length*7-1)*86400000);
        }
        assert.equal(Date.parse(p.recent.firstDay)-Date.parse(p.previous.lastDay),86400000);
        assert.equal(p.both+p.earlierOnly,p.previous.overRecords);
        assert.equal(p.both+p.recentOnly,p.recent.overRecords);
        assert.equal(p.changePoints,earlier.percent===null||recent.percent===null?null:recent.percent-earlier.percent);
      }
      const emptyComparison=(await f.get((periodsPath+'8').replace(branchAId,branchA2Id))).json();
      assert.deepEqual([emptyComparison.previous.percent,emptyComparison.recent.percent,emptyComparison.changePoints,emptyComparison.both],[null,null,null,0]);
      assert.equal((await f.get(periodsPath+'4','counter')).statusCode,403);
      assert.equal((await f.get((periodsPath+'4').replace(branchAId,branchBId))).statusCode,403);

      const saved=await f.post(base+'/'+key+'/my-time-target',{minutes,expectedRevision:0});
      assert.equal(saved.statusCode,200,saved.body);
      const registerPath=base+'/my-time-targets?day=2025-02-07&weeks=';
      for(const length of [4,8,13]){
        const savedList=await f.get(registerPath+length);assert.equal(savedList.statusCode,200,savedList.body);
        const list=savedList.json(),expected=(await f.get(periodsPath+length)).json();
        assert.equal(list.weeks,length);assert.equal(list.items.length,1);assert.equal(list.items[0].key,key);
        assert.deepEqual(list.items[0].previous,expected.previous);assert.deepEqual(list.items[0].selected,expected.recent);
      }
      assert.deepEqual((await f.get(registerPath+'8','reviewer')).json().items,[]);
      assert.deepEqual((await f.get((registerPath+'8').replace(branchAId,branchA2Id))).json().items,[]);
      assert.equal((await f.get(base+'/my-time-targets?weeks=8')).statusCode,400);
      assert.equal((await f.get(registerPath+'6')).statusCode,400);

      const total=history.items.reduce((sum:number,w:{total:number})=>sum+w.total,0);
      const above=history.items.reduce((sum:number,w:{above:number})=>sum+w.above,0);
      assert.deepEqual([history.total,history.above,history.percent,history.distinctRecordsOver],[total,above,100*above/total,1]);
      for(const length of [4,8]){
        const shorter=(await f.get(path+length)).json();assert.deepEqual(shorter.items,history.items.slice(-length));
      }
      const empty=(await f.get((path+'4').replace(branchAId,branchA2Id))).json();
      assert.deepEqual([empty.total,empty.above,empty.percent,empty.distinctRecordsOver],[0,0,null,0]);
      assert.equal((await f.get(path+'4','counter')).statusCode,403);
      assert.equal((await f.get((path+'4').replace(branchAId,branchBId))).statusCode,403);
      for(const url of [path+'1',path+'5',path+'04',(path+'4').replace(String(minutes)+'&','-1&'),(path+'4').replace('2025-02-07','2099-02-07')]){
        assert.equal((await f.get(url)).statusCode,400,url);
      }
    }finally{await f.close();}
  }finally{await db.close();}
}
