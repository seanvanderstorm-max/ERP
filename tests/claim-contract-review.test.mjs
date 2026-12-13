import test from 'node:test';
import assert from 'node:assert/strict';
import {loadReviewSupplements,sameReviewScope,verifyClaimContractReview} from '../src/lib/claim-contract-review.mjs';

const job={id:'job',branchId:'branch',customerId:'customer',propertyId:'property',revision:4};
const claim={id:'claim',jobId:'job',branchId:'branch',revision:3,source:{branchId:'branch',customerId:'customer',propertyId:'property',revision:1},data:{carrier:'Carrier',claimReference:'123'}};
const supp={id:'s1',jobId:'job',branchId:'branch',claimId:'claim',revision:1,source:{jobId:'job',branchId:'branch',claimRevision:2,claimSnapshot:{id:'claim',revision:2}},sourceStale:true,data:{title:'Test',status:'prepared',requestedCents:'10000',responseCents:null}};
const contract={record:{id:'c1',jobId:'job',branchId:'branch',customerId:'customer',propertyId:'property',revision:3,state:'converted',title:'Example'},conversion:{jobId:'job',contractId:'c1',contractRevision:2,snapshot:{job:{id:'job',branchId:'branch',customerId:'customer',propertyId:'property'},contractId:'c1',contractRevision:2,mode:'synthetic',legalAccepted:false,handoff:{}}}};
const source=()=>structuredClone({job,claim,supplements:[supp],contract});
test('preserves separate observed amounts, missing response, stale source and exact contract revision',()=>{const x=verifyClaimContractReview(source());assert.equal(x.supplements[0].data.responseCents,null);assert.equal(x.supplements[0].sourceStale,true);assert.equal(x.contract.conversion.contractRevision,2);assert.equal(verifyClaimContractReview({...source(),contract:null}).contract,null);});
test('rejects unrelated records, stale revision mislabeling, duplicate supplements and malformed money',()=>{for(const mutate of [x=>x.supplements[0].jobId='other',x=>x.supplements[0].sourceStale=false,x=>x.supplements.push(structuredClone(x.supplements[0])),x=>x.supplements[0].data.requestedCents='1.00',x=>x.contract.conversion.snapshot.contractRevision=7,x=>x.contract.record.customerId='other']){const x=source();mutate(x);assert.throws(()=>verifyClaimContractReview(x));}});
test('access scope preserves opaque subject case while normalizing UUID case and ordering',()=>{const a={subject:'A',tenantId:'B',entityId:'C',branchIds:['D','E'],grants:['read','write']};assert.equal(sameReviewScope(a,{...a,tenantId:'b',branchIds:['e','d'],grants:['write','read']}),true);assert.equal(sameReviewScope(a,{...a,subject:'a'}),false);assert.equal(sameReviewScope(a,{...a,grants:['read']}),false);assert.equal(sameReviewScope(a,{...a,branchIds:['D']}),false);});
test('supplement paging requires explicit terminal cursor and strictly increasing IDs',async()=>{const id=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`, pages=[{items:[{id:id(1)}],nextCursor:id(1)},{items:[{id:id(2)}],nextCursor:null}];let calls=0;assert.equal((await loadReviewSupplements({request:async()=>pages[calls++]},id(3))).length,2);await assert.rejects(()=>loadReviewSupplements({request:async()=>({items:[]})},id(3)));calls=0;await assert.rejects(()=>loadReviewSupplements({request:async()=>[pages[0],{items:[{id:id(1)}],nextCursor:null}][calls++]},id(3)));await assert.rejects(()=>loadReviewSupplements({request:async()=>({items:[],nextCursor:id(1)})},id(3)));});

test('supplement paging continues past 100 pages without dropping records',async()=>{
 const id=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`,claimId=id(999999);
 let calls=0;
 const api={request:async path=>{
  const query=new URL(path,'https://roofus.invalid').searchParams;
  assert.equal(query.get('claimId'),claimId);assert.equal(query.get('limit'),'100');
  assert.equal(query.get('afterId'),calls?id(calls*100):null);
  const count=calls===100?1:100,start=calls*100+1;calls++;
  return {items:Array.from({length:count},(_,i)=>({id:id(start+i)})),nextCursor:calls===101?null:id(start+count-1)};
 }};
 const result=await loadReviewSupplements(api,claimId);
 assert.equal(calls,101);assert.equal(result.length,10001);assert.equal(result[0].id,id(1));assert.equal(result.at(-1).id,id(10001));
});

test('a repeated supplement cursor after 100 pages still fails closed',async()=>{
 const id=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;let calls=0;
 const api={request:async()=>{calls++;return {items:[{id:id(calls>100?100:calls)}],nextCursor:id(calls>100?100:calls)};}};
 await assert.rejects(()=>loadReviewSupplements(api,id(999999)));assert.equal(calls,101);
});
