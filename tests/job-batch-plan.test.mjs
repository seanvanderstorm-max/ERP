import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildJobBatchPlan,jobChunkTuple} from '../src/lib/job-batch-plan.mjs';

const sha='a'.repeat(64),branchId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',customerId='cccccccc-cccc-4ccc-8ccc-cccccccccccc',propertyId='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const row=i=>({sourceId:` ${String(i).padStart(4,'0')} `,record:{branchId,customerId,propertyId,number:`J-${i}`,name:`Roof ${i}`,state:'draft'}});
test('canonical job tuple matches an independent Node SHA-256 and preserves exact IDs',async()=>{
 const plan=await buildJobBatchPlan(sha,[row(1)]),tuple=jobChunkTuple(sha,0,[row(1)]),expected=['roofus-job-chunk-v1',sha,0,[[' 0001 ',branchId,customerId,propertyId,'J-1','Roof 1','draft']]];
 assert.deepEqual(tuple,expected);assert.equal(plan.manifest[0].digest,createHash('sha256').update(JSON.stringify(expected)).digest('hex'));
});
test('stable job batches cover 201 rows and enforce uniqueness, size and request limits',async()=>{
 const rows=Array.from({length:201},(_,i)=>row(i)),a=await buildJobBatchPlan(sha,rows),b=await buildJobBatchPlan(sha,rows);
 assert.deepEqual(a.manifest,b.manifest);assert.deepEqual(a.chunks.map(c=>c.length),[100,100,1]);assert.deepEqual(a.chunks.flat(),rows);
 for(const [i,chunk] of a.chunks.entries())assert.ok(new TextEncoder().encode(JSON.stringify({fileSha256:sha,manifest:a.manifest,chunkIndex:i,rows:chunk})).length<=200*1024);
 await assert.rejects(buildJobBatchPlan(sha,[row(1),row(1)]));
});
test('escaped Unicode stays byte bounded and only normalized draft jobs enter tuples',async()=>{
 const rows=Array.from({length:100},(_,i)=>({sourceId:String(i)+'\x01'.repeat(490),record:{...row(i).record,name:'🍀'.repeat(90)}})),plan=await buildJobBatchPlan(sha,rows);
 assert.ok(plan.chunks.length>1);for(const [i,chunk] of plan.chunks.entries())assert.ok(new TextEncoder().encode(JSON.stringify({fileSha256:sha,manifest:plan.manifest,chunkIndex:i,rows:chunk})).length<=200*1024);
 assert.throws(()=>jobChunkTuple(sha,0,[{...row(0),record:{...row(0).record,branchId:branchId.toUpperCase()}}]));assert.throws(()=>jobChunkTuple(sha,0,[{...row(0),record:{...row(0).record,state:'ready'}}]));
});
