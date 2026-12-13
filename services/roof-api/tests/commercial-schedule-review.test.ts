import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prepareCommercialSchedule,checkCommercialScheduleReview} from '../src/commercial/schedule-review.js';

const id=(n:number)=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`;
const schedule=()=>({source:{jobId:id(1),branchId:id(2),contractId:id(3),contractVersionId:id(4),contractSnapshotSha256:'a'.repeat(64)},throughDate:'2026-11-30',contractAmountBasis:'net_sales',declaredContractCents:'10000000',lines:[{key:'roof',description:'Roof',scheduledCents:'6000000'},{key:'material',description:'Materials',scheduledCents:'4000000'}]});
const review=(s=schedule())=>{const {sha256}=prepareCommercialSchedule(s);return {schedule:s,submittedSha256:sha256,expectedSha256:sha256,preparedBy:id(8),reviewer:id(9),currentSource:s.source};};

test('exact SOV totals bind an explicit contract version without creating a decision or posting',()=>{
 const s=schedule(),frozen=structuredClone(s),prepared=prepareCommercialSchedule(s);assert.deepEqual(s,frozen);
 assert.equal(prepared.candidate.scheduledTotalCents,'10000000');assert.equal(prepared.candidate.sourceAuthority,'caller_declared_unverified');assert.equal(prepared.candidate.storedMaterialsAssessment,'not_evaluated');assert.equal(prepared.candidate.postingAuthorized,false);
 const result=checkCommercialScheduleReview(review(s));assert.equal(result.status,'review_proposal_only');assert.equal(result.reviewPersisted,false);assert.equal(result.financialEffect,'none');
});

test('independent review refuses self-review, stale source and modified exact snapshots',()=>{
 const r=review();assert.throws(()=>checkCommercialScheduleReview({...r,reviewer:r.preparedBy.toUpperCase()}));
 assert.throws(()=>checkCommercialScheduleReview({...r,currentSource:{...r.currentSource,contractVersionId:id(10)}}));
 assert.throws(()=>checkCommercialScheduleReview({...r,currentSource:{...r.currentSource,contractSnapshotSha256:'b'.repeat(64)}}));
 assert.throws(()=>checkCommercialScheduleReview({...r,schedule:{...r.schedule,throughDate:'2026-12-01'}}));
 assert.throws(()=>checkCommercialScheduleReview({...r,schedule:{...r.schedule,contractAmountBasis:'total_with_tax'}}));
 assert.throws(()=>checkCommercialScheduleReview({...r,expectedSha256:'c'.repeat(64)}));
});

test('bounded inputs reject ambiguity, extra financial fields, duplicates and imbalanced schedules',()=>{
 const s=schedule();for(const value of ['-1','01','1.0','1e3','1000000000000000000'])assert.throws(()=>prepareCommercialSchedule({...s,declaredContractCents:value}));
 assert.throws(()=>prepareCommercialSchedule({...s,declaredContractCents:'1'}));
 assert.throws(()=>prepareCommercialSchedule({...s,contractAmountBasis:'infer_from_tax'}));
 assert.throws(()=>{const {contractAmountBasis,...withoutBasis}=s;return prepareCommercialSchedule(withoutBasis);});
 assert.throws(()=>prepareCommercialSchedule({...s,throughDate:'2026-02-30'}));
 assert.throws(()=>prepareCommercialSchedule({...s,lines:[s.lines[0],{...s.lines[1],key:'ROOF'}]}));
 assert.throws(()=>prepareCommercialSchedule({...s,lines:[{...s.lines[0],scheduledCents:'0'},s.lines[1]]}));
 assert.throws(()=>prepareCommercialSchedule({...s,source:{...s.source,contractSnapshotSha256:'A'.repeat(64)}}));
 assert.throws(()=>prepareCommercialSchedule({...s,pendingChangesCents:'400000'}));
 assert.throws(()=>prepareCommercialSchedule({...s,lines:Array.from({length:101},(_,i)=>({...s.lines[0],key:String(i)}))}));
});

test('whole-cent totals are exact beyond JavaScript safe integers',()=>{
 const s=schedule(),r=prepareCommercialSchedule({...s,declaredContractCents:'9007199254740995',lines:[{key:'ONE',description:'One',scheduledCents:'9007199254740993'},{key:'TWO',description:'Two',scheduledCents:'2'}]});
 assert.equal(r.candidate.scheduledTotalCents,'9007199254740995');
});
