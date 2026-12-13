import assert from 'node:assert/strict';
import {measures} from '../../src/operating-baselines/definitions.js';
import {setupDatabase} from './database.js';
import {warehouseFrom} from './warehouse.js';
import {branchAId,branchA2Id,branchBId} from './principals.js';
import {baselineExample} from './baseline-example.js';

export async function checkWeeklyRecordSearch(key:string,from:string,to:string|null){
  const db=await setupDatabase();
  try{
    const f=await warehouseFrom(db);
    try{
      const m=measures.find(m=>m.key===key)!;assert.deepEqual([m.from,m.to],[from,to]);
      const fixture=await baselineExample(db,m,true);
      const base='/v1/branches/'+branchAId+'/operating-baselines';
      const catalog=(await f.get(base)).json().measures;
      assert.ok(catalog.find((r:{key:string})=>r.key===key).recordSearch);
      const endpoint=base+'/'+key+'/time-target/records';
      const params='?day=2025-02-07&minutes='+(to?180:2520);
      for(const week of ['previous','selected']){
        for(const outcome of ['all','within','over']){
          const url=endpoint+params+'&week='+week+'&outcome='+outcome;
          const unfiltered=await f.get(url);assert.equal(unfiltered.statusCode,200,unfiltered.body);
          const full=unfiltered.json(),row=full.items.find((r:{recordId:string})=>r.recordId===fixture.id);
          const terms=[fixture.id.toUpperCase(),...(row?.label?[row.label.toUpperCase()]:[]),...(row?.purchaseOrderNumber?[row.purchaseOrderNumber.toLowerCase()]:[])];
          for(const term of terms){
            const res=await f.get(url+'&search='+encodeURIComponent(' '+term+' '));assert.equal(res.statusCode,200,res.body);
            const r=res.json();
            assert.deepEqual([r.items,r.selectionVisits,r.records,r.visits,r.search,r.next],[row?[row]:[],full.visits,row?1:0,row?.visits??0,term,null]);
          }
          for(const term of ['%_','no-such-record-'+fixture.id]){
            const res=await f.get(url+'&search='+encodeURIComponent(term));assert.equal(res.statusCode,200,res.body);
            const r=res.json();assert.deepEqual([r.items,r.visits,r.records,r.next,r.selectionVisits],[[],0,0,null,full.visits]);
          }
        }
      }
      const path=endpoint+params+'&week=previous&outcome=all&search='+fixture.id;
      const other=await f.get(path.replace(branchAId,branchA2Id));assert.equal(other.statusCode,200);
      assert.deepEqual([other.json().items,other.json().selectionVisits],[[],0]);
      assert.equal((await f.get(path,'counter')).statusCode,403);
      assert.equal((await f.get(path.replace(branchAId,branchBId))).statusCode,403);
      assert.equal((await f.get(path.replace(fixture.id,'x'.repeat(201)))).statusCode,400);
      assert.equal((await f.get(path.replace(fixture.id,'%00'))).statusCode,400);
      const inactive=catalog.find((r:{recordSearch:boolean})=>!r.recordSearch);
      if(inactive)assert.equal((await f.get(path.replace('/'+key+'/','/'+inactive.key+'/'))).statusCode,404);
    }finally{await f.close();}
  }finally{await db.close();}
}
