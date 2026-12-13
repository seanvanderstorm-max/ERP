import assert from 'node:assert/strict';
import {measures} from '../../src/operating-baselines/definitions.js';
import {setupDatabase} from './database.js';
import {warehouseFrom} from './warehouse.js';
import {branchAId,branchA2Id,branchBId} from './principals.js';
import {baselineExample} from './baseline-example.js';

type Summary={recordId:string;visits:number;excessSeconds:number;purchaseOrderNumber?:string};
export async function checkRecordMovement(key:string,from:string,to:string|null){
  const db=await setupDatabase();
  try{
    const f=await warehouseFrom(db);
    try{
      const m=measures.find(m=>m.key===key)!;assert.deepEqual([m.from,m.to],[from,to]);
      const fixture=await baselineExample(db,m,true);
      const base='/v1/branches/'+branchAId+'/operating-baselines';
      const catalog=(await f.get(base)).json().measures;
      assert.ok(catalog.find((r:{key:string})=>r.key===key).recordMovement);
      const target=base+'/'+key+'/time-target',path=target+'/record-movement';
      for(const [day,minutes] of [['2025-02-07',to?180:2520],['2025-02-14',0],['2025-02-07',100000]]){
        const q='?day='+day+'&minutes='+minutes;
        async function loadWeek(week:string){
          const res=await f.get(target+'/records'+q+'&outcome=all&week='+week);assert.equal(res.statusCode,200,res.body);
          assert.equal(res.json().next,null);
          return new Map<string,Summary>(res.json().items.map((row:Summary)=>[row.recordId,row]));
        }
        const a=await loadWeek('previous'),b=await loadWeek('selected');
        const ids=new Set([...a.keys(),...b.keys()]);assert.ok(ids.has(fixture.id));
        const seen=new Set<string>();
        for(const group of ['increased','decreased','unchanged','selected_only','previous_only']){
          const res=await f.get(path+q+'&group='+group);assert.equal(res.statusCode,200,res.body);
          const r=res.json();
          assert.deepEqual([r.branch,r.key,r.day,r.minutes,r.group,r.next,r.counts[group]],[branchAId,key,day,minutes,group,null,r.items.length]);
          assert.equal(Object.values<number>(r.counts).reduce((s,n)=>s+n,0),ids.size);
          for(const row of r.items){
            const prior=a.get(row.recordId),current=b.get(row.recordId);
            assert.ok(ids.has(row.recordId)&&!seen.has(row.recordId));seen.add(row.recordId);
            const delta=prior&&current?current.excessSeconds-prior.excessSeconds:null;
            const category=!prior?'selected_only':!current?'previous_only':delta!>0?'increased':delta!<0?'decreased':'unchanged';
            assert.deepEqual([row.category,row.change,row.previousVisits,row.selectedVisits,row.previousExcess,row.selectedExcess,row.purchaseOrderNumber],[category,delta,prior?.visits??null,current?.visits??null,prior?.excessSeconds??null,current?.excessSeconds??null,(current??prior)?.purchaseOrderNumber]);
            assert.equal(category,group);
          }
        }
        assert.deepEqual(seen,ids);
      }
      const q='?day=2025-02-07&minutes=180&group=increased',url=path+q;
      assert.equal((await f.get(url,'counter')).statusCode,403);
      assert.equal((await f.get(url.replace(branchAId,branchBId))).statusCode,403);
      const other=await f.get(url.replace(branchAId,branchA2Id));assert.equal(other.statusCode,200);assert.deepEqual(other.json().items,[]);
      for(const bad of [url+'&offset=-1',url.replace('increased','invalid'),url+'&week=previous'])assert.equal((await f.get(bad)).statusCode,400);
      const inactive=catalog.find((r:{recordMovement:boolean})=>!r.recordMovement);
      if(inactive)assert.equal((await f.get(url.replace('/'+key+'/','/'+inactive.key+'/'))).statusCode,404);
    }finally{await f.close();}
  }finally{await db.close();}
}
