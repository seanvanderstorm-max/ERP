import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildPropertyBatchPlan,propertyChunkTuple} from '../src/lib/property-batch-plan.mjs';

const sha='a'.repeat(64),customerId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const row=i=>({sourceId:` ${String(i).padStart(4,'0')} `,record:{customerId,addressLine1:`${i} Main`,city:'Austin',stateCode:'TX',postalCode:'00123'}});
test('canonical digest matches an independent Node SHA-256 and preserves exact IDs',async()=>{
 const rows=[row(1)],plan=await buildPropertyBatchPlan(sha,rows),tuple=propertyChunkTuple(sha,0,rows);
 const expected=createHash('sha256').update(JSON.stringify(['roofus-property-chunk-v1',sha,0,[[' 0001 ',customerId,'1 Main','Austin','TX','00123']]])).digest('hex');
 assert.deepEqual(tuple,['roofus-property-chunk-v1',sha,0,[[' 0001 ',customerId,'1 Main','Austin','TX','00123']]]);assert.equal(plan.manifest[0].digest,expected);
});
test('stable batches cover 201 rows, constrain complete request bodies and reject duplicates',async()=>{
 const rows=Array.from({length:201},(_,i)=>row(i)),a=await buildPropertyBatchPlan(sha,rows),b=await buildPropertyBatchPlan(sha,rows);
 assert.deepEqual(a.manifest,b.manifest);assert.deepEqual(a.chunks.map(c=>c.length),[100,100,1]);assert.deepEqual(a.chunks.flat(),rows);
 for(const [i,chunk] of a.chunks.entries())assert.ok(new TextEncoder().encode(JSON.stringify({fileSha256:sha,manifest:a.manifest,chunkIndex:i,rows:chunk})).length<=200*1024);
 await assert.rejects(buildPropertyBatchPlan(sha,[row(1),row(1)]));
});
test('large escaped UTF-8 values stay bounded and noncanonical values fail closed',async()=>{
 const rows=Array.from({length:100},(_,i)=>({sourceId:String(i)+'\x01'.repeat(490),record:{...row(i).record,addressLine1:'🍀'.repeat(100)}}));
 const plan=await buildPropertyBatchPlan(sha,rows);assert.ok(plan.chunks.length>1);
 for(const [i,chunk] of plan.chunks.entries())assert.ok(new TextEncoder().encode(JSON.stringify({fileSha256:sha,manifest:plan.manifest,chunkIndex:i,rows:chunk})).length<=200*1024);
 assert.throws(()=>propertyChunkTuple(sha,0,[{...row(0),record:{...row(0).record,customerId:customerId.toUpperCase()}}]));
});
