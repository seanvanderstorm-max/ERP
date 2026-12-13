import {test} from 'node:test';
import assert from 'node:assert/strict';
import {draftCommercialSchedule,transitionCommercialSchedule} from '../src/commercial/schedule-lifecycle-draft.js';
const id=(n:number)=>`00000000-0000-4000-8000-${n.toString(16).padStart(12,'0')}`;
const source={jobId:id(1),branchId:id(2),contractId:id(3),contractVersionId:id(4),contractSnapshotSha256:'a'.repeat(64)};
const schedule={source,throughDate:'2026-11-30',contractAmountBasis:'net_sales',declaredContractCents:'10000',lines:[{key:'ROOF',description:'Roof',scheduledCents:'10000'}]};
const command=(state:ReturnType<typeof draftCommercialSchedule>,action:string,actor=id(8))=>({action,actor,expectedRevision:state.revision,currentSource:source,acknowledgedSha256:state.candidateSha256,reviewNote:action==='review'?'Synthetic independent review':''});

test('draft and separate review remain an unverified, unpersisted nonfinancial model',()=>{
 const draft=draftCommercialSchedule(schedule,id(8));const submitted=transitionCommercialSchedule(draft,command(draft,'submit'));
 const reviewed=transitionCommercialSchedule(submitted,command(submitted,'review',id(9)));
 assert.equal(reviewed.state,'reviewed');assert.equal(reviewed.reviewedBy,id(9));assert.equal(reviewed.revision,3);
 assert.equal(reviewed.authority,'caller_declared_unverified');assert.equal(reviewed.reviewPersisted,false);assert.equal(reviewed.postingAuthorized,false);assert.equal(reviewed.financialEffect,'none');
});
test('stale revision, changed source, self-review and changed snapshot fail closed',()=>{
 const draft=draftCommercialSchedule(schedule,id(8)),submitted=transitionCommercialSchedule(draft,command(draft,'submit'));
 assert.throws(()=>transitionCommercialSchedule(draft,{...command(draft,'submit'),expectedRevision:2}));
 assert.throws(()=>transitionCommercialSchedule(draft,{...command(draft,'submit'),currentSource:{...source,contractVersionId:id(5)}}));
 assert.throws(()=>transitionCommercialSchedule(draft,{...command(draft,'submit'),acknowledgedSha256:'b'.repeat(64)}));
 assert.throws(()=>transitionCommercialSchedule(submitted,command(submitted,'review',id(8))));
 assert.throws(()=>transitionCommercialSchedule(submitted,{...command(submitted,'review',id(9)),reviewNote:' '}));
 assert.throws(()=>transitionCommercialSchedule({...submitted,candidate:{...submitted.candidate,postingAuthorized:true}},command(submitted,'review',id(9))));
 assert.throws(()=>transitionCommercialSchedule(submitted,{...command(submitted,'review',id(9)),action:'post'}));
});
test('candidate object key ordering does not prevent verifying equivalent retained JSON',()=>{
 const draft=draftCommercialSchedule(schedule,id(8));
 const reorder=(x:unknown):unknown=>Array.isArray(x)?x.map(reorder):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).reverse().map(([k,v])=>[k,reorder(v)])):x;
 const stored={...draft,candidate:reorder(draft.candidate)};
 const result=transitionCommercialSchedule(stored,command(draft,'submit'));
 assert.equal(result.state,'in_review');
});
test('transition output does not retain mutable references to caller input',()=>{
 const draft=draftCommercialSchedule(schedule,id(8)),submitted=transitionCommercialSchedule(draft,command(draft,'submit'));
 draft.candidate.schedule.lines[0]!.description='Changed after transition';
 assert.equal(submitted.candidate.schedule.lines[0]!.description,'Roof');
});
