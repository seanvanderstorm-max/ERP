import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planRelationships} from '../tools/jobnimbus/migration-plan.mjs';

const u=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
function fixture(){return {
 sources:{customers:[{id:'c1'}],properties:[{id:'p1',customerId:'c1'}],jobs:[{id:'j1',customerId:'c1',propertyId:'p1',branchId:'branch 01'}]},
 destinations:{customers:[{id:u(1)}],properties:[{id:u(2),customerId:u(1)}],branches:[{id:u(3)}]},
 crosswalk:{customers:[{sourceId:'c1',destinationId:u(1)}],properties:[{sourceId:'p1',destinationId:u(2)}],branches:[{sourceId:'branch 01',destinationId:u(3)}]}
};}
test('explicit relationships resolve against a supplied snapshot without mutating it',()=>{
 const input=fixture(),before=structuredClone(input),result=planRelationships(input);
 assert.deepEqual(input,before);assert.equal(result.status,'ready_for_review');assert.equal(result.destinationSnapshotVerified,false);
 assert.deepEqual(result.jobs,[{sourceId:'j1',customerId:u(1),propertyId:u(2),branchId:u(3),issues:[]}]);
});
test('missing mappings and missing source parents are reported instead of guessed',()=>{
 const input=fixture();input.crosswalk.customers=[];input.sources.jobs[0].propertyId='missing';
 const out=planRelationships(input);assert.equal(out.status,'review_required');
 assert.ok(out.customers[0].issues.includes('mapping_missing'));assert.ok(out.jobs[0].issues.includes('source_property_missing'));
 assert.equal(out.jobs[0].customerId,null);assert.equal(out.jobs[0].propertyId,null);
});
test('ambiguous source IDs and duplicate destination mappings never silently merge',()=>{
 const input=fixture();input.sources.customers.push({id:'c1'},{id:'c2'});input.crosswalk.customers.push({sourceId:'c2',destinationId:u(1)});
 const out=planRelationships(input);assert.equal(out.status,'review_required');
 assert.ok(out.customers[0].issues.includes('source_id_duplicate'));assert.ok(out.customers[2].issues.includes('destination_target_duplicate'));
 assert.equal(out.jobs[0].customerId,null);
});
test('source and destination parent inconsistencies block a job relationship',()=>{
 const input=fixture();input.sources.customers.push({id:'c2'});input.sources.jobs[0].customerId='c2';
 input.destinations.properties[0].customerId=u(9);
 const out=planRelationships(input);assert.ok(out.properties[0].issues.includes('destination_customer_mismatch'));
 assert.ok(out.jobs[0].issues.includes('source_customer_mismatch'));assert.equal(out.jobs[0].propertyId,null);
});
test('duplicate mappings and nonexistent destination references remain unresolved',()=>{
 const input=fixture();input.crosswalk.branches.push({sourceId:'branch 01',destinationId:u(9)});
 input.crosswalk.properties[0].destinationId=u(9);
 const out=planRelationships(input);assert.ok(out.jobs[0].issues.includes('branch_mapping_ambiguous'));
 assert.ok(out.properties[0].issues.includes('destination_missing'));assert.equal(out.jobs[0].branchId,null);
});
test('malformed, extra and oversized input is rejected instead of silently truncated',()=>{
 const a=fixture();a.sources.jobs[0].unexpected=true;assert.throws(()=>planRelationships(a));
 const b=fixture();b.destinations.customers[0].id='not-a-uuid';assert.throws(()=>planRelationships(b));
 const c=fixture();c.sources.customers=Array.from({length:10001},(_,i)=>({id:String(i)}));assert.throws(()=>planRelationships(c));
});
test('source IDs are exact including case, leading zero and whitespace; UUIDs canonicalize',()=>{
 const input=fixture();input.sources.customers[0].id=' 001a ';input.sources.properties[0].customerId=' 001a ';input.sources.jobs[0].customerId=' 001a ';
 input.crosswalk.customers[0].sourceId=' 001a ';input.destinations.customers[0].id='AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA';
 input.destinations.properties[0].customerId='AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA';input.crosswalk.customers[0].destinationId='AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA';
 let out=planRelationships(input);assert.equal(out.status,'ready_for_review');assert.equal(out.jobs[0].customerId,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
 input.crosswalk.customers[0].sourceId=' 001A ';out=planRelationships(input);assert.equal(out.customers[0].destinationId,null);assert.ok(out.globalIssues.some(x=>x.code==='mapping_source_missing'));
});
test('duplicate properties and jobs remain unresolved, including different parent relationships',()=>{
 const input=fixture();input.sources.customers.push({id:'c2'});input.sources.properties.push({id:'p1',customerId:'c2'});input.sources.jobs.push({...input.sources.jobs[0]});
 const out=planRelationships(input);assert.ok(out.jobs.every(j=>j.issues.includes('source_id_duplicate')));
 assert.ok(out.properties.every(p=>p.issues.includes('source_id_duplicate')));assert.ok(out.jobs.every(j=>j.propertyId===null));
});
test('orphan mappings cannot claim a destination already targeted by an observed source',()=>{
 const input=fixture();input.crosswalk.customers.push({sourceId:'unknown',destinationId:u(1)});
 const out=planRelationships(input);assert.ok(out.globalIssues.some(x=>x.code==='mapping_source_missing'));assert.ok(out.customers[0].issues.includes('destination_target_duplicate'));
});
test('an entirely empty source requires review',()=>{
 const input=fixture();input.sources={customers:[],properties:[],jobs:[]};input.crosswalk={customers:[],properties:[],branches:[]};
 const out=planRelationships(input);assert.equal(out.status,'review_required');assert.equal(out.globalIssues[0].code,'no_source_records');
});
