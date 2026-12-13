import test from 'node:test';
import assert from 'node:assert/strict';
import {billingDraft,billingSourceCommand,billingSourcesPath,validBillings,validBillingTotals} from '../src/lib/wip-billing-reconciliation.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),job={id:id(1),branchId:id(2),customerId:id(3)},day='2026-10-01',hash='a'.repeat(64);
const evidence={kind:'external_reference',reference:'Dated accounting report',sha256:hash},sign=async data=>({...data,sha256:await handoffReportHash(data)});
const draft={...billingDraft(null),billingDate:day,sourceSystem:'QuickBooks',accountReference:'Dallas',documentKey:'inv-100',reference:'INV-100',lineReference:'1',description:'Installed roof',gross:'38000',retained:'3800',tax:'0',evidence};
const facts=(n,k,g,r,rev=null)=>({id:id(n),sourceId:id(20+n),revision:2,sha256:hash,jobId:job.id,branchId:job.branchId,customerId:job.customerId,sourceSystem:'QuickBooks',accountReference:'Dallas',documentKey:k+'-1',reference:k+'-01',lineReference:'1',
  kind:k,billingDate:day,description:'Registered billing line',grossCents:g,retainedCents:r,taxCents:'0',reverses:rev,economicKey:n.toString(16).padStart(64,'0'),bookStatus:'externally_recorded',sourceKind:'external_billing',apiPath:billingSourcesPath(job)+'/'+id(20+n)+'/revisions/2'});
test('a partial reversal keeps its actual original and included retainage is counted once',async()=>{
  const inv=facts(1,'invoice','3800000','380000'),credit=facts(2,'credit','-200000','-20000'),reversal=facts(3,'reversal','-100000','-10000',{sourceId:inv.sourceId,revision:inv.revision,sha256:inv.sha256});
  const items=[inv,credit,reversal].map(s=>({key:s.economicKey,status:'available',source:s,reports:[s],reason:null}));
  const totals={invoiceGrossCents:'3800000',creditGrossCents:'-200000',reversalGrossCents:'-100000',grossBilledCents:'3500000',retainedIncludedCents:'350000',taxCents:'0',netDueBeforePaymentsCents:'3150000'};
  const e={id:id(66),revision:1,previousSha256:null,jobId:job.id,branchId:job.branchId,customerId:job.customerId,cutoff:day,actor:'Controller',createdAt:day+'T18:00:00Z',action:'save_billing_reconciliation',items,totals,sourceReference:'Month-end invoice register',previewSha256:hash,evidence,financialEffect:'none'};
  assert.ok(await validBillings(await sign(e),job,day));assert.equal(await validBillings(await sign({...e,items:[...items,items[0]]}),job,day),false);
  assert.equal(validBillingTotals({...totals,grossBilledCents:'3850000'}),false);
  assert.equal(await validBillings(await sign({...e,items:[items[0],items[2]]}),job,day),false);
});
test('tax-only lines, unapplied credits and exact signed reversal references remain distinct',()=>{
  assert.equal(billingSourceCommand(null,{...draft,gross:'0',retained:'0',tax:'8.25'},day).taxCents,'825');
  assert.throws(()=>billingSourceCommand(null,{...draft,gross:'0',retained:'0',tax:'0'},day));
  assert.throws(()=>billingSourceCommand(null,{...draft,gross:'-5',retained:'0'},day));
  assert.throws(()=>billingSourceCommand(null,{...draft,retained:'38100'},day));
  assert.throws(()=>billingSourceCommand(null,{...draft,kind:'reversal',gross:'-5',retained:'0',tax:'1'},day));
  const ref={sourceId:id(50),revision:2,sha256:hash};
  assert.deepEqual(billingSourceCommand(null,{...draft,kind:'reversal',gross:'-5',retained:'-1',tax:'0',reverses:ref},day).reverses,ref);
});
