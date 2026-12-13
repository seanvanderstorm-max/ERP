import assert from 'node:assert/strict';
import {measures} from '../../src/operating-baselines/definitions.js';
import {setupDatabase} from './database.js';
import {warehouseFrom} from './warehouse.js';
import {branchAId,branchA2Id,branchBId} from './principals.js';
import {baselineExample} from './baseline-example.js';

type Row={previousExcess:number|null;selectedExcess:number|null;previousVisits:number|null;selectedVisits:number|null};
function totals(rows:Row[]){
  function sum(key:keyof Row){
    const values=rows.map(row=>row[key]).filter((n):n is number=>n!==null);
    return values.length?values.reduce((a,b)=>a+b,0):null;
  }
  const previousExcess=sum('previousExcess'),selectedExcess=sum('selectedExcess');
  return {n:rows.length,previousExcess,selectedExcess,previousVisits:sum('previousVisits'),selectedVisits:sum('selectedVisits'),
    contribution:(selectedExcess??0)-(previousExcess??0)};
}
export async function checkMovementTotals(key:string,from:string,to:string|null){
  const db=await setupDatabase();
  try{
    const f=await warehouseFrom(db);
    try{
      const m=measures.find(m=>m.key===key)!;assert.deepEqual([m.from,m.to],[from,to]);
      await baselineExample(db,m,true);
      const base='/v1/branches/'+branchAId+'/operating-baselines';
      const catalog=(await f.get(base)).json().measures;
      assert.ok(catalog.find((r:{key:string})=>r.key===key).movementTotals);
      const target=base+'/'+key+'/time-target',path=target+'/record-movement';
      const groups=['increased','decreased','unchanged','selected_only','previous_only'];
      for(const [day,minutes] of [['2025-02-07',to?180:2520],['2025-02-14',0],['2025-02-07',100000]]){
        const q='?day='+day+'&minutes='+minutes;
        const res=await f.get(path+q+'&group=increased&totals=1');assert.equal(res.statusCode,200,res.body);
        const {reconciliation:r}=res.json();
        const observed:Row[]=[];
        for(const group of groups){
          const list=await f.get(path+q+'&group='+group);assert.equal(list.statusCode,200,list.body);
          const page=list.json();assert.equal(page.reconciliation,undefined);assert.equal(page.next,null);
          assert.deepEqual(r[group],page.items.length?totals(page.items):undefined);
          observed.push(...page.items);
        }
        assert.deepEqual(r.all,totals(observed));
        const week=await f.get(target+q+'&week=previous&outcome=all');assert.equal(week.statusCode,200,week.body);
        const {previous,selected}=week.json();assert.deepEqual([r.all.previousExcess,r.all.selectedExcess,r.all.previousVisits??0,r.all.selectedVisits??0],[previous.combinedExcessSeconds,selected.combinedExcessSeconds,previous.total,selected.total]);
        const tail=await f.get(path+q+'&group=decreased&offset=50&totals=1');assert.equal(tail.statusCode,200);
        assert.deepEqual(tail.json().reconciliation,r);assert.deepEqual(tail.json().items,[]);
      }
      const url=path+'?day=2025-02-07&minutes=180&group=increased&totals=1';
      assert.equal((await f.get(url,'counter')).statusCode,403);
      assert.equal((await f.get(url.replace(branchAId,branchBId))).statusCode,403);
      const empty=await f.get(url.replace(branchAId,branchA2Id));assert.equal(empty.statusCode,200);
      assert.deepEqual(empty.json().reconciliation,{all:totals([])});
      assert.equal((await f.get(url.replace('totals=1','totals=true'))).statusCode,400);
      const inactive=catalog.find((r:{movementTotals:boolean})=>!r.movementTotals);
      if(inactive)assert.equal((await f.get(url.replace('/'+key+'/','/'+inactive.key+'/'))).statusCode,404);
    }finally{await f.close();}
  }finally{await db.close();}
}
