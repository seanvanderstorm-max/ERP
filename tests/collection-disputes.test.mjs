import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {eventPin} from '../src/lib/collection-applications.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
import {blankSourceEvidence,invoiceRecordCommand,openDisputeCommand,readDisputes,validCollectionHistory,validDispute,validInvoiceItem,validNativeInvoicePage,verifyCollectionEvidenceHistory} from '../src/lib/collection-disputes.mjs';

const today='2026-11-21',job={id:randomUUID(),branchId:randomUUID(),customerId:randomUUID()};
const form={kind:'external',sourceSystem:'QuickBooks',accountReference:'Texas ledger',invoiceReference:'QB-77',invoiceDate:'2026-11-01',invoice:'1000.00',balanceAsOf:'2026-11-12',
  portions:[{payerRole:'carrier',payerName:'Claim desk',assigned:'500',outstanding:'400'},{payerRole:'homeowner',payerName:'Smith',assigned:'250',outstanding:'200'}],sourceReference:'Invoice register',
  evidence:{...blankSourceEvidence(),reference:'Balance report on November 12'}};
const scope={jobId:job.id,branchId:job.branchId,customerId:job.customerId,financialEffect:'none'};
async function event(data){const e={...scope,createdAt:'2026-11-20T12:00:00Z',...data};return {...e,sha256:await handoffReportHash(e)};}
const stamp=e=>({event:eventPin(e),actor:e.actor,createdAt:e.createdAt});
async function invoice(){
  const {action,...command}=invoiceRecordCommand(form,null,today),sourceId=randomUUID();
  const raw={...command,...command.source,sourceStatus:'externally_recorded'};delete raw.kind;
  const first=await event({id:sourceId,sourceId,action,revision:1,previousSha256:null,actor:'Preparer',data:raw}),
    second=await event({id:randomUUID(),sourceId,action:'verify',revision:2,previousSha256:first.sha256,actor:'Reviewer',data:{reason:'Reconciled to source ledger.'}});
  const item={...scope,sourceId,sourceCurrent:true,revision:2,sha256:second.sha256,status:'verified',record:{...raw,...stamp(first)},review:{action:'verify',...second.data,...stamp(second)},
    voided:null,canReview:false,canVoid:true,portionBalances:command.portions.map((p,payerIndex)=>({...p,payerIndex,disputedCents:'0',availableCents:p.outstandingCents})),unassignedCents:'25000'};
  return {item,events:[first,second]};
}
test('uninsured job source needs no receipt or claim and preserves the unassigned balance',async()=>{
  assert.equal(readDisputes({grants:['jobs:read','billing:read','claim-collections:read']}),true);
  const {item,events}=await invoice();
  assert.equal(validInvoiceItem(item,job),true);assert.equal(validCollectionHistory(events,item,'sourceId',job),true);assert.equal(await verifyCollectionEvidenceHistory(events),true);
  assert.equal(validInvoiceItem({...item,unassignedCents:'0'},job),false);
  const bad=structuredClone(events);bad[0].data.sourceReference='Different ledger';assert.equal(await verifyCollectionEvidenceHistory(bad),false);
  assert.throws(()=>invoiceRecordCommand({...form,portions:[...form.portions,{...form.portions[0],payerName:' CLAIM desk '}]},null,today));
  assert.throws(()=>invoiceRecordCommand({...form,balanceAsOf:'2026-10-30'},null,today));
});
test('pins a single verified payer, retains a separately dated dispute and prevents using another payer’s surplus',async()=>{
  const {item}=await invoice();
  const form={amount:'175',payerIndex:'0',disputedDate:'2026-11-05',reason:'Original communication.\nStill under review.',evidence:{kind:'external_reference',reference:'Letter 27',sha256:''}};
  const cmd=openDisputeCommand(item,form,today);
  assert.equal(cmd.payerIndex,0);assert.equal(cmd.amountCents,'17500');assert.equal(cmd.invoiceSha256,item.review.event.sha256);
  const reduced=structuredClone(item);Object.assign(reduced.portionBalances[0],{disputedCents:'17500',availableCents:'22500'});
  assert.equal(validInvoiceItem(reduced,job),true);assert.equal(reduced.portionBalances[1].availableCents,'20000');assert.throws(()=>openDisputeCommand(reduced,{...form,amount:'225.01'},today));
  const {source,sourceSystem,accountReference,invoiceReference,invoiceDate,invoiceCents,sourceStatus,balanceAsOf}=item.record,disputeId=randomUUID();
  const facts={disputeId,invoice:{sourceId:item.sourceId,review:item.review.event,source,sourceSystem,accountReference,invoiceReference,invoiceDate,invoiceCents,sourceStatus,balanceAsOf},
    payer:{payerIndex:0,...item.record.portions[0]},amountCents:cmd.amountCents,reason:cmd.reason,evidence:cmd.evidence,disputedDate:cmd.disputedDate};
  const e=await event({id:disputeId,disputeId,action:'open',revision:1,previousSha256:null,actor:'Preparer',data:facts});
  const d={...scope,...facts,revision:1,sha256:e.sha256,status:'open',opened:stamp(e),voided:null};
  assert.equal(validDispute(d,job),true);assert.equal(validCollectionHistory([e],d,'disputeId',job),true);
  assert.equal(validDispute(d,{...job,customerId:randomUUID()}),false);
});
test('accepts a fresh native invoice edition including when no receipt exists and checks its pagination cursor',()=>{
  const s={kind:'roofus',invoiceId:randomUUID(),invoiceVersionId:randomUUID()},candidate={source:s,sourceSystem:'RoofUs',accountReference:'Entity',invoiceReference:'PI-01',
    invoiceDate:form.invoiceDate,invoiceCents:'100000',sourceStatus:'accepted_preparation'};
  assert.deepEqual(invoiceRecordCommand({...form,kind:'roofus'},candidate,today).source,s);assert.throws(()=>invoiceRecordCommand({...form,kind:'roofus'},null,today));
  assert.equal(validNativeInvoicePage({items:[candidate],nextAfterId:s.invoiceId},null),true);
  assert.equal(validNativeInvoicePage({items:[candidate],nextAfterId:s.invoiceVersionId},null),false);
});
test('preserves original disputed and outstanding balances after a native invoice revision closes it to new disputes',async()=>{
  const {item}=await invoice(),updated=structuredClone(item);
  updated.record.source={kind:'roofus',invoiceId:randomUUID(),invoiceVersionId:randomUUID()};updated.record.sourceStatus='accepted_preparation';updated.sourceCurrent=false;
  updated.portionBalances=updated.portionBalances.map((p,i)=>({...p,disputedCents:i?'0':'5000',availableCents:'0'}));
  assert.equal(validInvoiceItem(updated,job),true);
  updated.portionBalances[0].availableCents='35000';assert.equal(validInvoiceItem(updated,job),false);
  assert.equal(validInvoiceItem({...item,sourceCurrent:false},job),false);
});
