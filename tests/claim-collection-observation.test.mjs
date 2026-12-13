import test from 'node:test';
import assert from 'node:assert/strict';
import {collectionFormPayload,collectionFormFromRecord,emptyCollectionObservation,validCollectionData,verifyCollectionObservation} from '../src/lib/claim-collection-observation.mjs';

const uid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const ctx={tenantId:uid(1),entityId:uid(2),branchIds:[uid(3)]};
const claim={id:uid(4),jobId:uid(5),branchId:uid(3),revision:2};
const data=()=>({title:'Endorsement',category:'mortgage_endorsement',status:'waiting',partyRole:'mortgagee',partyName:'Mortgage holder',amountCents:'0',fundsStage:'check_reported_received',observedDate:'2026-11-01',followUpDate:'2026-12-01',notes:'Reported by staff'});
const record=()=>({id:uid(6),tenantId:ctx.tenantId,entityId:ctx.entityId,branchId:claim.branchId,jobId:claim.jobId,claimId:claim.id,revision:1,sourceStale:true,source:{claimVersionId:uid(7),claimRevision:1,jobId:claim.jobId,branchId:claim.branchId,claimSnapshot:{id:claim.id,jobId:claim.jobId,branchId:claim.branchId,revision:1}},data:data()});

test('form keeps absent and zero amount distinct with integer-cent conversion',()=>{
 const blank={...emptyCollectionObservation(),title:'Reported check'};assert.equal(collectionFormPayload(blank).amountCents,null);
 assert.equal(collectionFormPayload({...blank,amount:'0'}).amountCents,'0');assert.equal(collectionFormPayload({...blank,amount:'500.25'}).amountCents,'50025');
 assert.equal(collectionFormFromRecord(record()).amount,'0.00');
 for(const amount of ['-1','1.234','1e4','10000000000000.00'])assert.throws(()=>collectionFormPayload({...blank,amount}));
});
test('form fails closed on invalid fields, dates, statuses and unknown keys',()=>{
 const blank={...emptyCollectionObservation(),title:'Reported check'};
 for(const invalid of [{...blank,title:' '},{...blank,category:'approved'},{...blank,fundsStage:'verified_cash'},{...blank,followUpDate:'2026-02-30'},{...blank,notes:'\0'},{...blank,unknown:'x'}])assert.throws(()=>collectionFormPayload(invalid));
 assert.equal(validCollectionData({...data(),amountCents:'00'}),false);
});
test('valid observation must be scoped and pinned to the same claim, job and branch',()=>{
 assert.equal(verifyCollectionObservation(record(),claim,ctx).data.amountCents,'0');
 const wrong=[{...record(),tenantId:uid(8)},{...record(),entityId:uid(8)},{...record(),branchId:uid(8)},{...record(),claimId:uid(8)},{...record(),jobId:uid(8)},{...record(),sourceStale:false},{...record(),source:{...record().source,claimRevision:3}},{...record(),source:{...record().source,claimSnapshot:{...record().source.claimSnapshot,jobId:uid(8)}}}];
 for(const bad of wrong)assert.throws(()=>verifyCollectionObservation(bad,claim,ctx));
 assert.throws(()=>verifyCollectionObservation(record(),claim,{...ctx,branchIds:[]}));
});
