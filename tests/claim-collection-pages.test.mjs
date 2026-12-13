import {test} from 'node:test';
import assert from 'node:assert/strict';
import {listAllCollectionObservations,allCollectionObservationHistory} from '../src/lib/claim-collection-pages.mjs';

const id=n=>`00000000-0000-0000-0000-${n.toString(16).padStart(12,'0')}`;
const ctx={tenantId:id(1),entityId:id(2),branchIds:[id(3)]},claim={id:id(4),jobId:id(5),branchId:id(3),revision:1};
const data={title:'Reported',category:'other',status:'unknown',partyRole:'not_recorded',partyName:'',amountCents:null,fundsStage:'not_recorded',observedDate:'',followUpDate:'',notes:''};
const source={claimVersionId:id(6),jobId:claim.jobId,branchId:claim.branchId,claimRevision:1,claimSnapshot:{id:claim.id,jobId:claim.jobId,branchId:claim.branchId,revision:1}};
const record=n=>({id:id(n),tenantId:ctx.tenantId,entityId:ctx.entityId,claimId:claim.id,jobId:claim.jobId,branchId:claim.branchId,revision:1,source,sourceStale:false,data});

test('collection observations traverse more than 100 validated cursor pages',async()=>{
 const api={collectionObservationsPage:async(_claim,after)=>{const n=after?parseInt(after.slice(-12),16)+1:100;return {items:[record(n)],nextCursor:n===200?null:id(n)};}};
 assert.equal((await listAllCollectionObservations(api,claim,ctx)).length,101);
});
test('repeated collection cursor fails closed',async()=>{
 const api={collectionObservationsPage:async()=>({items:[record(100)],nextCursor:id(100)})};
 await assert.rejects(listAllCollectionObservations(api,claim,ctx));
});
test('observation history traverses more than 100 validated version pages',async()=>{
 const r={...record(100),revision:101};
 const api={collectionObservationVersionsPage:async(_id,after)=>{const n=after+1;return {versions:[{number:n,action:n===1?'create':'update',snapshot:{...r,revision:n}}],nextVersion:n===101?null:n};}};
 assert.equal((await allCollectionObservationHistory(api,r,claim,ctx)).length,101);
});
test('repeated history cursor fails closed',async()=>{
 const r={...record(100),revision:2};
 const api={collectionObservationVersionsPage:async()=>({versions:[{number:1,action:'create',snapshot:{...r,revision:1}}],nextVersion:1})};
 await assert.rejects(allCollectionObservationHistory(api,r,claim,ctx));
});
