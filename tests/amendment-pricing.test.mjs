import test from 'node:test';
import assert from 'node:assert/strict';
import {blankPriceLine,priceRequest,priceSourceKey,savedPriceDraft,validPricing,validPricingReport} from '../src/lib/amendment-pricing.mjs';
const sha='a'.repeat(64),source={linkId:'link',code:'RF',description:'Deck',sourceCents:'2000',committedElsewhereCents:'500',availableCents:'1500'};
const report={revision:1,sha256:sha,candidates:[source],pricing:null};
const line=(kind,code,amount,allocated='')=>({...blankPriceLine(kind),code,label:code,amount,sourceKey:allocated?priceSourceKey(source):'',allocated});
test('adds, deducts and quotes alternates independently including a negative net',()=>{
  const draft={note:' Engineer scope ',items:[line('addition','a','12.50','12.50'),line('deduction','b','30'),line('alternate','c','20')]};
  const req=priceRequest(report,draft);
  const pricing={note:req.note,items:req.items,totals:{additionsCents:'1250',deductionsCents:'3000',alternatesCents:'2000',netChangeCents:'-1750'}};
  assert.equal(validPricing(pricing),true);assert.equal(validPricingReport({...report,pricing}),true);
  assert.equal(req.items[0].code,'A');assert.equal(req.items[0].sourceAllocation.amountCents,'1250');
  assert.equal(validPricing({...pricing,totals:{...pricing.totals,netChangeCents:'250'}}),false);
  const revision=savedPriceDraft({...report,pricing});assert.equal(revision.items[0].allocated,'12.50');assert.equal(revision.items[2].kind,'alternate');
});
test('linked additions respect shared remaining capacity, even across two draft rows',()=>{
  const form={note:'Carrier file',items:[line('addition','a','12.50','10'),line('addition','b','5.01','5.01')]};
  assert.throws(()=>priceRequest(report,form),/exceed the available balance for RF/);
  form.items[1].allocated='5.00';assert.ok(priceRequest(report,form));
  form.items[1].kind='alternate';assert.throws(()=>priceRequest(report,form),/positive source allocation/);
  form.items[1]=line('deduction','a','1');assert.throws(()=>priceRequest(report,form),/unique code/);
  assert.equal(validPricingReport({...report,candidates:[{...source,availableCents:'2000'}]}),false);
});
test('pricing remains readable while a signed or awaiting-verification offer forbids repricing',()=>{
  const locked={...report,editable:false};
  assert.equal(validPricingReport(locked),true);
  assert.equal(validPricingReport({...report,editable:'unknown'}),false);
  assert.throws(()=>priceRequest(locked,{note:'Revised',items:[line('addition','A','10')]}),/Pricing is locked/);
});
