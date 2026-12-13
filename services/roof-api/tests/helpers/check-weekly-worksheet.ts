import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {measures} from '../../src/operating-baselines/definitions.js';
import {setupDatabase} from './database.js';
import {warehouseFrom} from './warehouse.js';
import {branchAId,branchA2Id,branchBId,tenantAWriter} from './principals.js';
import {withScope} from '../../src/db/scope.js';
import {baselineExample} from './baseline-example.js';

export async function checkWeeklyWorksheet(key:string,from:string,to:string|null,compare=false,trace=false,search=false,subtotal=false,remainder=false){
  const db=await setupDatabase();
  try{
    const f=await warehouseFrom(db);
    try{
      const m=measures.find(r=>r.key===key)!;assert.deepEqual([m.from,m.to],[from,to]);
      const path='/v1/branches/'+branchAId+'/operating-baselines/'+key+'/time-target/record-movement';
      const params='?day=2025-02-07&minutes='+(to?180:2520);
      const preview=async(q:string)=>{const res=await f.get(path+q+'&group=increased&totals=1');assert.equal(res.statusCode,200,res.body);return res.json();};
      const empty=await preview(params);if(compare)assert.equal(empty.worksheet.canCompare,true);const prior=empty.worksheet.sha256;
      const tracePath=(hash:string,group:string,offset=0)=>path+params+'&group='+group+'&offset='+offset+'&worksheetSha256='+hash;
      const currentGroup=to?'decreased':'increased';
      const fixture=await baselineExample(db,m,true);
      if(trace){
        assert.equal(empty.worksheet.canTrace,true);
        assert.equal((await f.get(tracePath(prior,currentGroup))).statusCode,409);
        const hash=(await preview(params)).worksheet.sha256;
        const traced=await f.get(tracePath(hash,currentGroup));assert.equal(traced.statusCode,200,traced.body);
        assert.equal(traced.json().worksheet.sha256,hash);assert.equal(traced.json().items[0].recordId,fixture.id);
        if(search){
          assert.equal(traced.json().worksheet.canSearch,true);
          const find=(term:string,proof=hash)=>tracePath(proof,currentGroup)+'&search='+encodeURIComponent(term);
          const found=await f.get(find(' '+fixture.id.toUpperCase()+' '));assert.equal(found.statusCode,200,found.body);
          assert.deepEqual(found.json().items,traced.json().items);
          assert.equal(found.json().matches,1);assert.equal(found.json().search,fixture.id.toUpperCase());
          if(subtotal){
            const expected=traced.json().reconciliation[currentGroup];
            assert.equal(found.json().worksheet.canSubtotal,true);
            assert.equal(found.json().worksheet.sha256,hash);
            assert.equal(traced.json().matchedSubtotal,undefined);
            assert.deepEqual(found.json().matchedSubtotal,expected);
            const pastPage=await f.get(tracePath(hash,currentGroup,50)+'&search='+fixture.id);
            assert.equal(pastPage.statusCode,200);assert.deepEqual(pastPage.json().items,[]);
            assert.deepEqual(pastPage.json().matchedSubtotal,expected);
            if(remainder){
              const emptyGroup={n:0,previousVisits:null,selectedVisits:null,previousExcess:null,selectedExcess:null,contribution:0};
              assert.deepEqual(found.json().outsideSearch,emptyGroup);
              assert.deepEqual(pastPage.json().outsideSearch,emptyGroup);
              assert.equal(traced.json().outsideSearch,undefined);
            }
          }
          for(const term of ['%_','absent contributor']){
            const none=await f.get(find(term));assert.equal(none.statusCode,200);assert.equal(none.json().matches,0);
            if(remainder)assert.deepEqual(none.json().outsideSearch,traced.json().reconciliation[currentGroup]);
            if(subtotal)assert.deepEqual(none.json().matchedSubtotal,{n:0,previousVisits:null,selectedVisits:null,previousExcess:null,selectedExcess:null,contribution:0});
            assert.equal(none.json().next,null);assert.deepEqual(none.json().reconciliation,traced.json().reconciliation);
          }
          assert.equal((await f.get(find('a'.repeat(201)))).statusCode,400);
          assert.equal((await f.get(find(fixture.id,prior))).statusCode,409);
          assert.equal((await f.get(find(fixture.id),'counter')).statusCode,403);
          assert.equal((await f.get(path+params+'&group='+currentGroup+'&search=abc')).statusCode,400);
        }
        const tail=await f.get(tracePath(hash,currentGroup,50));assert.equal(tail.statusCode,200);assert.deepEqual(tail.json().items,[]);
        assert.equal((await f.get(tracePath('invalid',currentGroup))).statusCode,400);
        assert.equal((await f.get(tracePath(hash,currentGroup),'counter')).statusCode,403);
        assert.equal((await f.get(tracePath(hash,currentGroup).replace(branchAId,branchBId))).statusCode,403);
      }
      assert.equal((await f.get(path+'/worksheet.csv'+params+'&sha256='+prior)).statusCode,409);
      for(const q of [params,'?day=2025-02-14&minutes=0','?day=2025-02-07&minutes=100000']){
        const review=await preview(q);
        const file=await f.get(path+'/worksheet.csv'+q+'&sha256='+review.worksheet.sha256);
        assert.equal(file.statusCode,200,file.body);assert.match(file.headers['content-type'] as string,/^text\/csv/);
        assert.ok(String(file.headers['cache-control']).split(',').map(part=>part.trim()).includes('no-store'));
        assert.equal(file.headers['content-disposition'],'attachment; filename="'+review.worksheet.filename+'"');
        assert.equal(createHash('sha256').update(file.rawPayload).digest('hex'),review.worksheet.sha256);
        const [header,...lines]=file.body.trimEnd().split('\r\n');assert.ok(header?.startsWith('entity_id,branch_id,measure_key,'));
        assert.equal(lines.length,6);assert.ok(!file.body.includes(fixture.id));
        for(const [i,group] of ['all','increased','decreased','unchanged','selected_only','previous_only'].entries()){
          const line=lines[i]!,r=review.reconciliation[group];
          assert.ok(line.startsWith('"'+f.admin.entityId+'","'+branchAId+'","'+key+'",'));
          assert.deepEqual(line.split(',').slice(-7),[group,r?.n??0,r?.previousVisits??'',r?.selectedVisits??'',r?.previousExcess??'',r?.selectedExcess??'',r?.contribution??0].map(String));
        }
        const tail=await f.get(path+q+'&group=previous_only&offset=50&totals=1');
        assert.deepEqual(tail.json().worksheet,review.worksheet);
      }
      const review=await preview(params),url=path+'/worksheet.csv'+params+'&sha256='+review.worksheet.sha256;
      assert.equal((await f.get(url,'counter')).statusCode,403);
      assert.equal((await f.get(url.replace(branchAId,branchBId))).statusCode,403);
      assert.equal((await f.get(url.replace(branchAId,branchA2Id))).statusCode,409);
      assert.equal((await f.get(url.replace(review.worksheet.sha256,'invalid'))).statusCode,400);
      await withScope(db.owner,tenantAWriter,c=>c.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'finance:export') WHERE id=$1",[f.admin.subject]));
      assert.equal((await f.get(url)).statusCode,403);
      if(trace)assert.equal((await f.get(tracePath(review.worksheet.sha256,currentGroup))).statusCode,403);
      const readOnly=await preview(params);assert.deepEqual(readOnly.reconciliation,review.reconciliation);assert.equal(readOnly.worksheet,undefined);
    }finally{await f.close();}
  }finally{await db.close();}
}
