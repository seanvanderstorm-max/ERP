import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseOverlapCrosswalk,buildOverlapIndex,resolveImportOverlap,verifyOverlapTargets} from '../src/lib/import-overlap-review.mjs';

const tenant='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',entity='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',branch='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222',c='33333333-3333-4333-8333-333333333333';
const scope={tenantId:tenant,entityId:entity,branchIds:[branch]};
const fixture=(kind,mappings)=>({format:'roofus-source-crosswalk-v1',kind,fileSha256:'a'.repeat(64),tenantId:tenant,entityId:entity,mappings});
const bytes=x=>new TextEncoder().encode(typeof x==='string'?x:JSON.stringify(x));
const parse=(entries,kind='customers')=>parseOverlapCrosswalk(bytes(fixture(kind,entries)),scope,kind);
const rec=(id,extra={})=>({id,tenantId:tenant,entityId:entity,disabledAt:null,...extra});
test('compares exact source IDs and classifies duplicates, repeats and both conflict directions',()=>{
 const first=parse([{sourceId:' 001 ',destinationId:a},{sourceId:'002',destinationId:b}]);
 const second=parse([{sourceId:' 001 ',destinationId:a},{sourceId:'002',destinationId:c},{sourceId:'other',destinationId:b}]);
 const index=buildOverlapIndex([first,second]);
 const result=resolveImportOverlap({headers:['id'],rows:[[' 001 '],['001'],['002'],['other'],['dup'],['dup'],['  ']]},0,index);
 assert.deepEqual(result.rows.map(r=>r.status),['repeated_mapping','no_selected_match','conflicting_mapping','shared_target','no_selected_match','no_selected_match','invalid_source']);
 assert.deepEqual(result.rows.map(r=>r.duplicateCandidate),[false,false,false,false,true,true,false]);
 assert.equal(result.counts.repeated_mapping,1);assert.equal(result.counts.conflicting_mapping,1);assert.equal(result.counts.shared_target,2);assert.equal(result.rows[2].conflictingMapping,true);assert.equal(result.rows[2].sharedTarget,true);assert.equal(result.counts.duplicate_candidate,2);assert.equal(result.totalRows,7);
 assert.deepEqual(result.rows[0].destinationIds,[a]);assert.deepEqual(result.rows[1].destinationIds,[]);assert.equal(result.selectedFiles,2);
});
test('selected match remains advisory and repeat source→same target differs from conflict',()=>{
 const one=parse([{sourceId:'01',destinationId:a}]),two=parse([{sourceId:'01',destinationId:a}]);
 assert.equal(resolveImportOverlap({headers:['id'],rows:[['01']]},0,buildOverlapIndex([one])).rows[0].status,'matched');
 assert.equal(resolveImportOverlap({headers:['id'],rows:[['01']]},0,buildOverlapIndex([one,two])).rows[0].status,'repeated_mapping');
});
test('rejects wrong kind/scope, ambiguous objects, malformed mappings, duplicate keys and invalid UTF-8',()=>{
 const f=fixture('customers',[{sourceId:'x',destinationId:a}]);
 for(const mutate of [x=>x.kind='jobs',x=>x.tenantId=b,x=>x.entityId=b,x=>x.fileSha256='bad',x=>x.extra=true,x=>x.mappings[0].sourceId=' ',x=>x.mappings[0].destinationId='bad']){const copy=structuredClone(f);mutate(copy);assert.throws(()=>parseOverlapCrosswalk(bytes(copy),scope,'customers'));}
 const duplicate=JSON.stringify(f).replace('"kind":"customers"','"kind":"customers","\\u006bind":"customers"');assert.throws(()=>parseOverlapCrosswalk(bytes(duplicate),scope,'customers'));
 assert.throws(()=>parseOverlapCrosswalk(new Uint8Array([0xc3,0x28]),scope,'customers'));
 assert.throws(()=>parseOverlapCrosswalk(new Uint8Array(5*1024*1024+1),scope,'customers'));
});
test('within-file duplicate source and destination IDs fail, while cross-file duplicates are classified',()=>{
 assert.throws(()=>parse([{sourceId:'a',destinationId:a},{sourceId:'a',destinationId:b}]));
 assert.throws(()=>parse([{sourceId:'a',destinationId:a},{sourceId:'b',destinationId:a}]));
 assert.throws(()=>buildOverlapIndex([]));assert.throws(()=>buildOverlapIndex(Array(21).fill([{sourceId:'a',destinationId:a}])));
 assert.throws(()=>buildOverlapIndex([[{sourceId:'a',destinationId:a},{sourceId:'a',destinationId:b}]]));
});
test('current scoped customers must be present and active; other-company data fails closed',()=>{
 const index=buildOverlapIndex([parse([{sourceId:'a',destinationId:a},{sourceId:'b',destinationId:b}])]);
 const result=resolveImportOverlap({headers:['id'],rows:[['a'],['b'],['unknown']]},0,index);
 const checked=verifyOverlapTargets(result,'customers',[rec(a),rec(b,{disabledAt:'2026-01-01'})],scope);
 assert.deepEqual(checked.rows.map(r=>r.status),['matched','matched','no_selected_match']);assert.deepEqual(checked.rows.map(r=>r.unavailableTarget),[false,true,null]);assert.equal(checked.counts.target_unavailable,1);
 assert.throws(()=>verifyOverlapTargets(result,'customers',[rec(a,{entityId:c})],scope));assert.throws(()=>verifyOverlapTargets(result,'customers',[rec(a),rec(a)],scope));
});
test('job target must be in an assigned branch and non-archived',()=>{
 const index=buildOverlapIndex([parse([{sourceId:'a',destinationId:a},{sourceId:'b',destinationId:b},{sourceId:'c',destinationId:c}],'jobs')]);
 const result=resolveImportOverlap({headers:['id'],rows:[['a'],['b'],['c']]},0,index);
 const checked=verifyOverlapTargets(result,'jobs',[rec(a,{branchId:branch,state:'draft'}),rec(b,{branchId:branch,state:'archived'}),rec(c,{branchId:b,state:'ready'})],scope);
 assert.deepEqual(checked.rows.map(r=>r.status),['matched','matched','matched']);assert.deepEqual(checked.rows.map(r=>r.unavailableTarget),[false,true,true]);
});
test('duplicates, conflict directions and unavailable targets remain independent warnings',()=>{
 const first=parse([{sourceId:'x',destinationId:a},{sourceId:'y',destinationId:b}]);
 const second=parse([{sourceId:'x',destinationId:c},{sourceId:'z',destinationId:b}]);
 const result=resolveImportOverlap({headers:['id'],rows:[['x'],['x'],['y']]},0,buildOverlapIndex([first,second]));
 const checked=verifyOverlapTargets(result,'customers',[rec(a),rec(b,{disabledAt:'2026-01-01'})],scope);
 assert.deepEqual(checked.rows.map(r=>r.status),['conflicting_mapping','conflicting_mapping','shared_target']);
 assert.deepEqual(checked.rows.map(r=>r.duplicateCandidate),[true,true,false]);
 assert.deepEqual(checked.rows.map(r=>r.unavailableTarget),[true,true,true]);
 assert.equal(checked.counts.duplicate_candidate,2);assert.equal(checked.counts.target_unavailable,3);assert.equal(checked.counts.conflicting_mapping,2);assert.equal(checked.counts.shared_target,1);
});
test('supports more than 2,000 selected and candidate records without truncation',()=>{
 const items=Array.from({length:5001},(_,i)=>({sourceId:'id'+i,destinationId:`00000000-0000-4000-8000-${i.toString(16).padStart(12,'0')}`}));
 const index=buildOverlapIndex([parse(items)]),result=resolveImportOverlap({headers:['id'],rows:items.map(x=>[x.sourceId])},0,index);
 assert.equal(result.rows.length,5001);assert.equal(result.counts.matched,5001);assert.deepEqual(result.rows.at(-1).destinationIds,[items.at(-1).destinationId]);
});
