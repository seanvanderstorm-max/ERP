import test from 'node:test';
import assert from 'node:assert/strict';
import {handoffReportHash} from '../src/lib/claim-handoff.mjs';
import {billingDollars,billingValues,canReadServiceBilling,checkBillingHead,checkBillingHistory,dollarsToCents} from '../src/lib/service-billing.mjs';

test('service billing uses exact integer cents for manual dollar input and ledger display',()=>{
  assert.deepEqual(['0','0.01','42','42.5','42.50'].map(dollarsToCents),[0,1,4200,4250,4250]);
  for(const raw of ['1e3','3.005','-1','90071992547409.92'])assert.throws(()=>dollarsToCents(raw));
  assert.equal(billingDollars('-1234567890123456789'),'−$12,345,678,901,234,567.89');
  const form={fields:[{key:'rateCents',label:'Rate',type:'integer',min:0,max:12000,required:true}]};
  assert.deepEqual(billingValues(form,{rateCents:'120'}),{rateCents:12000});
  assert.throws(()=>billingValues(form,{rateCents:'120.01'}));
  assert.throws(()=>billingValues(form,{}));
});
test('only the assigned branch and the complete finance read grant set expose service billing',()=>{
  const grants=['jobs:read','finance:read','finance:entity','cost:read','billing:read'],job={branchId:'b'};
  assert.ok(canReadServiceBilling({branchIds:['b'],grants},job));
  assert.equal(canReadServiceBilling({branchIds:['a'],grants},job),false);
  for(const missing of grants)assert.equal(canReadServiceBilling({branchIds:['b'],grants:grants.filter(g=>g!==missing)},job),false);
});
test('empty and paged private histories bind the commercial and field heads to the same ticket',async()=>{
  const ticket={id:crypto.randomUUID(),jobId:crypto.randomUUID(),branchId:'b',revision:4,latestSha256:'a'.repeat(64)};
  const head={jobId:ticket.jobId,ticketId:ticket.id,branchId:'b',revision:0,latestSha256:null,ticketRevision:4,ticketSha256:ticket.latestSha256,forms:[],allForms:[]};
  checkBillingHead(head,ticket);
  await checkBillingHistory({items:[],nextBeforeRevision:null},head);
  assert.throws(()=>checkBillingHead({...head,ticketId:crypto.randomUUID()},ticket));
  assert.throws(()=>checkBillingHead({...head,ticketSha256:'b'.repeat(64)},ticket));
  const event={id:crypto.randomUUID(),jobId:ticket.jobId,ticketId:ticket.id,kind:'labor_cost',revision:1,previousSha256:null,
    actor:'finance',createdAt:'2026-11-20T12:00:00Z',ticketRevision:4,ticketSha256:ticket.latestSha256,values:{rateCents:4200},amountCents:'6650'};
  const first={...event,sha256:await handoffReportHash(event)},secondSource={...event,id:crypto.randomUUID(),revision:2,previousSha256:first.sha256};
  const second={...secondSource,sha256:await handoffReportHash(secondSource)},state={...head,revision:2,latestSha256:second.sha256};
  await checkBillingHistory({items:[second],nextBeforeRevision:2},state);
  await checkBillingHistory({items:[first],nextBeforeRevision:null},state,second);
  await assert.rejects(checkBillingHistory({items:[],nextBeforeRevision:null},state));
  await assert.rejects(checkBillingHistory({items:[first],nextBeforeRevision:null},state));
  await assert.rejects(checkBillingHistory({items:[{...second,amountCents:'9999'}],nextBeforeRevision:2},state));
  await assert.rejects(checkBillingHistory({items:[second],nextBeforeRevision:2},{...state,ticketSha256:'b'.repeat(64)}));
});
