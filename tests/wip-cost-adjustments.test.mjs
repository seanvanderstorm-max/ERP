import test from 'node:test';
import assert from 'node:assert/strict';
import {adjustmentCommand,adjustedCostTotals,bucketKey,verifiedAdjustments,verifiedAdjustment} from '../src/lib/wip-cost-adjustments.mjs';
import {classPath} from '../src/lib/wip-cost-classification.mjs';
import {costSourcePath} from '../src/lib/wip-cost-inventory.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),job={id:id(1),branchId:id(2),customerId:id(3)},cutoff='2026-11-10',digest='a'.repeat(64);
const pin={id:id(4),revision:1,sha256:digest},classification={...pin,apiPath:classPath(job,cutoff)+'/revisions/1'},rule={code:'MIXED',treatment:'review_required',wording:'Match evidence for each use.',category:'all'};
const source={...pin,sourceKind:'external_cost',sourceId:pin.id,jobId:job.id,customerId:job.customerId,economicKey:digest,reference:'CR-01',lineReference:'1',vendorName:'Supplier',
  category:'materials',amountCents:'-10000',accountingDate:cutoff,serviceDate:null,evidenceKind:'credit',bookStatus:'externally_recorded',apiPath:costSourcePath(job)+'/'+pin.id+'/revisions/1'};
const bucket=(disposition,amountCents)=>({disposition,amountCents,ruleCode:disposition==='reversed'?null:'MIXED'});
const original=bucket('eligible','-10000'),row={key:digest,source,applicableRules:[rule],buckets:[original]};
const totals=(n)=>({sourceCents:n,eligibleCents:n,excludedCents:'0',awaitingEvidenceCents:'0'});
const r={jobId:job.id,cutoff,revision:0,sha256:null,classification,sourceCurrent:true,canRecord:true,canClose:false,canVoid:false,closed:false,events:[],items:[row],
  originalTotals:totals('-10000'),adjustedTotals:totals('-10000'),reversedCents:'0',financialEffect:'none'};
const evidence={kind:'external_reference',reference:'Accounting correction memo',sha256:digest},draft={kind:'reverse',from:bucketKey(original),amount:'-25',adjustmentDate:cutoff,reason:'Credit documented twice.',evidence};
test('signed adjustments consume only available dollars in the original bucket and preserve the named rule',()=>{
  const c=adjustmentCommand(r,'adjust_cost',row,draft,cutoff);assert.equal(c.amountCents,'-2500');assert.equal(c.toRuleCode,null);assert.equal(c.fromRuleCode,'MIXED');
  assert.throws(()=>adjustmentCommand(r,'adjust_cost',row,{...draft,amount:'-100.01'},cutoff),/exceeds the signed amount/);
  assert.throws(()=>adjustmentCommand(r,'adjust_cost',row,{...draft,amount:'25'},cutoff),/same sign/);
  const change=d=>adjustmentCommand(r,'adjust_cost',row,{...draft,kind:'reclassify',toRule:'MIXED',toDisposition:'excluded',...d},cutoff);
  assert.equal(change({}).toDisposition,'excluded');assert.throws(()=>change({toDisposition:'eligible'}),/different permitted/);
  assert.throws(()=>change({toRule:'OTHER'}),/applicable policy/);
});
test('a credit reversal raises adjusted cost, preserves the signed source, and retains balanced correction evidence',async()=>{
  assert.ok(await verifiedAdjustments(r,job,cutoff,1));assert.ok(adjustedCostTotals(r.originalTotals,totals('-7500'),'-2500'));
  const body={id:id(8),jobId:job.id,branchId:job.branchId,customerId:job.customerId,revision:1,previousSha256:null,classification,cutoff,actor:'controller',
    createdAt:cutoff+'T20:00:00Z',adjustmentDate:cutoff,reason:draft.reason,evidence,action:'adjust_cost',kind:'reverse',key:row.key,target:null,source,
    legs:[bucket('eligible','2500'),bucket('reversed','-2500')],amountCents:'-2500',adjustedTotals:totals('-7500'),reversedCents:'-2500',financialEffect:'none'};
  const event={...body,sha256:await handoffReportHash(body)};
  const after={...r,revision:1,sha256:event.sha256,canVoid:true,canClose:true,events:[event],adjustedTotals:body.adjustedTotals,reversedCents:'-2500',
    items:[{...row,buckets:[bucket('eligible','-7500'),bucket('reversed','-2500')]}]};
  assert.ok(await verifiedAdjustments(after,job,cutoff,1));assert.equal(adjustmentCommand(after,'void_cost_adjustment',event,draft,cutoff).targetSha256,event.sha256);
  assert.equal(await verifiedAdjustment({...event,reason:'Changed'},job,cutoff),false);
  assert.equal(await verifiedAdjustments({...after,adjustedTotals:totals('-12500')},job,cutoff,1),false);
  assert.equal(await verifiedAdjustments({...after,items:[row]},job,cutoff,1),false);
});
