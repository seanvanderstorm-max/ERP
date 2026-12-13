import test from 'node:test';
import assert from 'node:assert/strict';
import {candidateKey,externalRecordCommand,validApplicationCandidates,validExternalDetail,validExternalItem} from '../src/lib/collection-applications.mjs';
const pin=n=>({id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),revision:n,sha256:n.toString(16).padStart(64,'0')});
const claim={jobId:pin(20).id,branchId:pin(21).id},base={...claim,customerId:pin(22).id,sourceId:pin(1).id,createdAt:'2026-11-21T13:00:00Z',financialEffect:'none'};
const input={sourceSystem:'QuickBooks',accountReference:'TX operating',invoiceReference:'I-1',invoiceDate:'2026-11-19',invoice:'125.00',
  receiptReference:'R-1',receiptTrace:'ACH 001',receiptDate:'2026-11-18',receipt:'175.00',payerRole:'carrier',payerName:'Carrier services',applicationReference:'APP-5',
  applicationDate:'2026-11-20',applied:'90.00',evidence:{kind:'external_reference',reference:'Balance register',sha256:null}};
const {action:_,...data}=externalRecordCommand(input,'2026-11-21');
const events=[{...base,...pin(1),action:'record',actor:'Collector',previousSha256:null,data},{...base,...pin(2),action:'verify',actor:'Controller',previousSha256:pin(1).sha256,data:{reason:'Checked ledger entry'}}];
const item={...base,revision:2,sha256:pin(2).sha256,status:'verified',canReview:false,canVoid:true,record:{...data,actor:'Collector',event:pin(1),createdAt:base.createdAt},
  review:{action:'verify',reason:'Checked ledger entry',actor:'Controller',event:pin(2),createdAt:base.createdAt},voided:null};
test('external accounting amounts use integer cents and require actual dates after both source documents',()=>{
  assert.equal(data.appliedCents,'9000');assert.throws(()=>externalRecordCommand({...input,applied:'125.01'},'2026-11-21'));
  assert.throws(()=>externalRecordCommand({...input,applicationDate:'2026-11-17'},'2026-11-21'));
  assert.throws(()=>externalRecordCommand({...input,applicationDate:'2026-11-22'},'2026-11-21'));
});
test('independent review and protected branch, application identity and immutable detail agree',()=>{
  assert.ok(validExternalDetail({item,events},claim,item.sourceId));
  assert.equal(validExternalItem({...item,review:{...item.review,actor:'Collector'}},claim),false);
  assert.equal(validExternalDetail({item,events:[{...events[0],data:{...data,receiptTrace:'Other'}},events[1]]},claim,item.sourceId),false);
  assert.equal(validExternalItem({...item,branchId:pin(25).id},claim),false);
});
test('a native application can contain separately selectable allocations for two invoices',()=>{
  const source={kind:'roofus',applicationId:pin(2).id,applicationVersionId:pin(3).id,invoiceId:pin(4).id,invoiceVersionId:pin(5).id,receiptId:pin(6).id,receiptVersionId:pin(7).id};
  const a={...data,source,sourceStatus:'accepted_preparation',bankClearanceVerified:false,matchedCents:'1000',availableCents:'8000'};
  const b={...a,source:{...source,invoiceId:pin(8).id,invoiceVersionId:pin(9).id}};
  assert.notEqual(candidateKey(a),candidateKey(b));assert.ok(validApplicationCandidates({items:[a,b],nextCursor:'next'},'roofus',null));
  assert.equal(validApplicationCandidates({items:[a,a],nextCursor:null},'roofus',null),false);
  assert.equal(validApplicationCandidates({items:[{...a,bankClearanceVerified:true}],nextCursor:null},'roofus',null),false);
});
