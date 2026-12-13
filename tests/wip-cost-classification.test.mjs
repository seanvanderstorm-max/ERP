import test from 'node:test';
import assert from 'node:assert/strict';
import {classCommand,classTotals,verifiedClass,verifiedClassView,wholeDecisions} from '../src/lib/wip-cost-classification.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
import {costSourcePath,inventoryPath} from '../src/lib/wip-cost-inventory.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),job={id:id(1),branchId:id(2),customerId:id(3)},day='2026-11-15',h='a'.repeat(64),h2='b'.repeat(64);
const pin={id:id(7),revision:1,sha256:h},policy={...pin,policyId:id(9),name:'Cost policy',method:'cost_to_cost',apiPath:'/v1/branches/'+job.branchId+'/wip-policies/'+id(9)+'/revisions/1'};
const inventory={...pin,apiPath:inventoryPath(job,day)+'/revisions/1'},rule={code:'INSTALL',category:'labor',treatment:'eligible',wording:'Verified installation costs'};
const source={...pin,sourceId:pin.id,sourceKind:'external_cost',jobId:job.id,customerId:job.customerId,economicKey:h,reference:'AP404',lineReference:'1',vendorName:'A',category:'labor',amountCents:'20000',
  serviceDate:null,accountingDate:day,bookStatus:'externally_recorded',evidenceKind:'invoice',apiPath:costSourcePath(job)+'/'+pin.id+'/revisions/1'};
const credit={...source,economicKey:h2,evidenceKind:'credit',amountCents:'-1000',category:'other'};
const rows=[{key:h,source,applicableRules:[rule.code]},{key:h2,source:credit,applicableRules:[]}];
const view={jobId:job.id,cutoff:day,revision:0,sha256:null,latest:null,latestRestricted:false,sourceCurrent:false,canSave:true,inventory,policy,rules:[rule],rows,financialEffect:'none'};
const items=[{key:h,source,rule,ruleCode:rule.code,disposition:'eligible',amountCents:source.amountCents,reason:'Independent labor voucher.'},
  {key:h2,source:credit,ruleCode:null,rule:null,disposition:'awaiting_evidence',amountCents:credit.amountCents,reason:'No rule covers this category.'}];
test('all selected signed cost cents reconcile, including credits and uncovered policy categories',async()=>{
  assert.ok(await verifiedClassView(view,job,day));const draft=new Map(items.map(v=>[v.key,v]));const cmd=classCommand(view,draft,'');
  assert.equal(cmd.decisions[1].ruleCode,null);assert.deepEqual(classTotals(items),{sourceCents:'19000',eligibleCents:'20000',excludedCents:'0',awaitingEvidenceCents:'-1000'});
  assert.throws(()=>classCommand(view,new Map(draft).set(h,{...items[0],disposition:'excluded'}),''));
  assert.throws(()=>classCommand(view,new Map(draft).set(h2,{...items[1],disposition:'eligible'}),''));
});
test('historical classifications verify the original inventory and clear initial choices when the basis changed',async()=>{
  const raw={id:id(8),jobId:job.id,branchId:job.branchId,customerId:job.customerId,revision:1,previousSha256:null,actor:'controller',createdAt:day+'T16:00:00Z',
    cutoff:day,action:'classify_costs',inventory,policy,items,totals:classTotals(items),reason:null,financialEffect:'none'},e={...raw,sha256:await handoffReportHash(raw)};
  assert.ok(await verifiedClass(e,job,day));assert.equal(await verifiedClass({...e,totals:{...e.totals,eligibleCents:'10000'}},job,day),false);
  assert.equal(wholeDecisions({...view,sourceCurrent:true,latest:e}).get(h).ruleCode,rule.code);
  assert.equal(wholeDecisions({...view,sourceCurrent:false,latest:e}).get(h).disposition,'');
  assert.equal(await verifiedClassView({...view,rows:[{...rows[0],applicableRules:[]}]},job,day),false);
});
test('mixed costs and credits retain exact source-signed portions and reconcile without counting a line twice',async()=>{
  const flexible={...rule,treatment:'review_required'},r={...view,rules:[flexible]},parts=[{amount:'125.00',ruleCode:rule.code,disposition:'eligible',reason:'Installation'},
    {amount:'75.00',ruleCode:rule.code,disposition:'excluded',reason:'Owner allowance'}];
  const choices=new Map([[h,{portions:parts}],[h2,items[1]]]),cmd=classCommand(r,choices,'');
  assert.equal(cmd.action,'split_costs');assert.deepEqual(cmd.decisions[0].portions.map(p=>p.amountCents),['12500','7500']);
  assert.throws(()=>classCommand(r,new Map(choices).set(h,{portions:[parts[0],{...parts[1],amount:'75.01'}]}),''));
  assert.throws(()=>classCommand(r,new Map(choices).set(h,{portions:[{...parts[0],amount:'-1.00'},{...parts[1],amount:'201.00'}]}),''));
  const rows=[{...items[0],disposition:'split',ruleCode:null,rule:null,reason:null,portions:cmd.decisions[0].portions.map(p=>({...p,rule:flexible}))},items[1]];
  assert.deepEqual(classTotals(rows),{sourceCents:'19000',eligibleCents:'12500',excludedCents:'7500',awaitingEvidenceCents:'-1000'});
  const raw={id:id(15),jobId:job.id,customerId:job.customerId,branchId:job.branchId,cutoff:day,action:'split_costs',inventory,policy,items:rows,totals:classTotals(rows),reason:'Owner allowance detail.',
    financialEffect:'none',revision:2,previousSha256:h,actor:'controller',createdAt:day+'T16:00:00Z'},e={...raw,sha256:await handoffReportHash(raw)};
  assert.ok(await verifiedClass(e,job,day));assert.equal(wholeDecisions({...r,sourceCurrent:true,latest:e}).get(h).portions[1].amount,'75.00');
  const creditParts=parts.map((p,n)=>({...p,amount:n?'-3.00':'-7.00'})),creditR={...r,rows:[{...view.rows[1],source:{...credit,category:'labor'},applicableRules:[rule.code]}]};
  assert.deepEqual(classCommand(creditR,new Map([[h2,{portions:creditParts}]]),'').decisions[0].portions.map(p=>p.amountCents),['-700','-300']);
});
