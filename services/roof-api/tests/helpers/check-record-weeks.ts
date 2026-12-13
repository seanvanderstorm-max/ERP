import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {measures} from '../../src/operating-baselines/definitions.js';
import {setupDatabase} from './database.js';
import {warehouseFrom} from './warehouse.js';
import {branchAId,branchA2Id,branchBId} from './principals.js';
import {baselineExample} from './baseline-example.js';

type Visit={excessSeconds:number;revision:number;recordId:string;purchaseOrderNumber?:string};
export async function checkRecordWeeks(key:string,from:string,to:string|null){
  const db=await setupDatabase();
  try{
    const f=await warehouseFrom(db);
    try{
      const m=measures.find(m=>m.key===key)!;assert.deepEqual([m.from,m.to],[from,to]);
      const fixture=await baselineExample(db,m,true);
      const base='/v1/branches/'+branchAId+'/operating-baselines';
      const catalog=(await f.get(base)).json().measures;
      assert.ok(catalog.find((r:{key:string})=>r.key===key).recordWeeks);
      const detail=base+'/'+key+'/time-target/records/'+fixture.id;
      for(const day of ['2025-02-07','2025-02-14']){
        for(const minutes of [0,to?180:2520,100000]){
          const query='?day='+day+'&minutes='+minutes;
          const res=await f.get(detail+'/weeks'+query);assert.equal(res.statusCode,200,res.body);
          const r=res.json();assert.deepEqual([r.key,r.day,r.minutes,r.zone,r.branch,r.recordId],[key,day,minutes,'America/Chicago',branchAId,fixture.id]);
          for(const week of ['previous','selected']){
            const visits=await f.get(detail+query+'&outcome=all&week='+week);
            const p=r[week];
            if(visits.statusCode===404){
              assert.deepEqual([p.total,p.within,p.above,p.combinedExcessSeconds,p.percent],[0,0,0,null,null]);continue;
            }
            assert.equal(visits.statusCode,200,visits.body);
            const rows:Visit[]=visits.json().items,late=rows.filter(v=>v.excessSeconds>0);
            assert.ok(rows.every(v=>v.recordId===fixture.id));
            assert.deepEqual([p.day,p.cutoff,p.total,p.within,p.above,p.combinedExcessSeconds],[visits.json().ending,visits.json().cutoff,rows.length,rows.length-late.length,late.length,rows.reduce((s,v)=>s+v.excessSeconds,0)]);
          }
          const delta=r.previous.total&&r.selected.total?r.selected.combinedExcessSeconds-r.previous.combinedExcessSeconds:null;
          assert.equal(r.excessChangeSeconds,delta);
          if(to&&day==='2025-02-14')assert.equal(delta,null);
        }
      }
      const path=detail+'/weeks?day=2025-02-07&minutes=180';
      assert.equal((await f.get(path.replace(fixture.id,randomUUID()))).statusCode,404);
      assert.equal((await f.get(path.replace(branchAId,branchA2Id))).statusCode,404);
      assert.equal((await f.get(path.replace(branchAId,branchBId))).statusCode,403);
      assert.equal((await f.get(path,'counter')).statusCode,403);
      assert.equal((await f.get(path+'&outcome=within')).statusCode,400);
      assert.equal((await f.get(path.replace('minutes=180','minutes=-1'))).statusCode,400);
      const inactive=catalog.find((r:{recordWeeks:boolean})=>!r.recordWeeks);
      if(inactive)assert.equal((await f.get(path.replace('/'+key+'/','/'+inactive.key+'/'))).statusCode,404);
    }finally{await f.close();}
  }finally{await db.close();}
}
