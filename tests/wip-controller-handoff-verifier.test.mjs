import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {verifyControllerHandoff} from '../src/lib/verify-wip-controller-handoff.mjs';

const cutoff='2026-01-31',scope={branchId:'branch-1',cutoff,currency:'USD'},jobId='roof-1';
const sorted=v=>Array.isArray(v)?v.map(sorted):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,sorted(v[k])])):v;
const seal=v=>{const {sha256,...body}=v;return {...body,sha256:createHash('sha256').update(JSON.stringify(sorted(body))).digest('hex')};};
const event=(kind,extra={})=>seal({id:kind,branchId:scope.branchId,jobId,revision:1,cutoff,...extra});
const pin=e=>({id:e.id,revision:e.revision,sha256:e.sha256,apiPath:'/v1/jobs/'+jobId+'/evidence/'+e.id});
const source=(key,kind,grossCents,retainedCents)=>{const s={jobId,branchId:scope.branchId,id:key,sha256:'a'.repeat(64),bookStatus:'externally_recorded',
  economicKey:key,billingDate:cutoff,kind,grossCents,retainedCents,taxCents:'0'};return {status:'available',key,source:s,reports:[s],reversesKey:null};};
function packet(controlled=true,invalidHold=false,costToCost=false){
  const figures={earnedCents:'3200000',grossBilledCents:'3500000',retainedIncludedCents:'350000',billedExcludingRetainageCents:'3150000',
    positionCents:'-300000',overbilledCents:'300000',underbilledCents:'0',externalControlCents:controlled?'-301537':null,
    differenceCents:controlled?'1537':null,openDifferenceCents:'125'};
  const price=event('price',{data:{closingCents:'10000000'}}),acceptance=event('accept',{decision:'verify',mode:'observed',acceptedDate:cutoff,
    obligation:{code:'labor'},allocatedCents:figures.earnedCents});
  const billing=event('billing',{items:[source('invoice','invoice','3800000',invalidHold?'4000000':'380000'),source('credit','credit','-300000','-30000')],
    totals:{invoiceGrossCents:'3800000',creditGrossCents:'-300000',reversalGrossCents:'0',grossBilledCents:'3500000',retainedIncludedCents:'350000',
      taxCents:'0',netDueBeforePaymentsCents:'3150000'}});
  const forecast=costToCost?event('forecast',{totals:{eligibleActualCents:'3200000',eligibleForecastCents:'10000000'}}):null;
  const measurement=costToCost?event('measurement',{decision:'accept',data:{status:'available',position:{price:pin(price),forecast:pin(forecast)},
    eligibleActualCents:'3200000',eligibleForecastCents:'10000000',rawEarnedCents:'3200000',earnedCents:'3200000'}}):null;
  const accepted=costToCost?[]:[acceptance],earned={earnedCents:figures.earnedCents,price:pin(price),acceptances:accepted.map(pin),forecast:forecast?pin(forecast):null,measurement:measurement?pin(measurement):null};
  const position=event('position',{decision:'accept',candidate:seal({currency:'USD',cutoff,method:costToCost?'cost_to_cost':'point_in_time_acceptance',
    earned,billing:pin(billing),amounts:figures})});
  const control=controlled?event('control',{decision:'accept',position:pin(position),control:{throughDate:cutoff,currency:'USD',signConvention:'overbilling_positive',externalCents:'301537'},
    amounts:{roofUsPositionCents:'-300000',normalizedExternalCents:'-301537',differenceCents:'1537'}}):null;
  const rollforward=event('rollforward',{candidate:seal({tied:true,opening:{positionCents:'-200000'},closing:{position:pin(position),positionCents:'-300000'},
    effects:{priceEarnedCents:'0',actualCostEarnedCents:'0',forecastEarnedCents:'0',measurementAdjustmentCents:'0',billingEffectCents:'-100000',netMovementCents:'-100000'}})});
  const item=event('open-difference',{itemId:'april-case',originCutoff:'2025-12-31',date:cutoff,status:'open',differenceCents:'125'});
  const frozen=seal({jobId,cutoff,currency:'USD',position:pin(position),billing:pin(billing),price:pin(price),acceptances:earned.acceptances,
    forecast:earned.forecast,measurement:earned.measurement,rollforward:pin(rollforward),control:control?pin(control):null,controlStatus:controlled?'accepted':'missing',
    retainage:null,openItems:[{...pin(item),itemId:item.itemId,differenceCents:item.differenceCents}],figures});
  const sourcePaths={close:'/v1/jobs/'+jobId+'/wip-workpaper/positions/'+cutoff+'/close/revisions/1',acceptances:accepted.map(e=>pin(e).apiPath),openItems:[pin(item).apiPath]};
  for(const k of ['position','billing','price','forecast','measurement','control','retainage','rollforward'])sourcePaths[k]=frozen[k]?.apiPath??null;
  const row={job:{id:jobId,name:'Fixture roof'},close:event('close',{action:'review_close',decision:'accept',candidate:frozen}),position,billing,price,
    forecast,measurement,acceptances:accepted,control,rollforward,retainage:null,openItems:[item],figures,sourcePaths};
  return seal({format:'roofus-wip-controller-handoff-v1',scope,coverage:{population:'branch_jobs_with_cutoff_activity',includedFrozenCount:1,knownWithoutAcceptedCloseCount:0,restrictedSourceScope:false},financialEffect:'none',workpapers:[row],totals:{...figures,jobCount:1,controlCount:controlled?1:0,
    uncontrolledCount:controlled?0:1,controlledPositionCents:controlled?'-300000':'0',openItemCount:1}});
}
test('standalone totals separate gross credits, retainage inside gross, external signs and open prior-period items',async()=>{
  const p=packet(),result=await verifyControllerHandoff(p,p.sha256);
  assert.equal(result.receiptMatched,true);assert.equal(result.totals.differenceCents,'1537');assert.equal(result.openItemCount,1);
  assert.equal((await verifyControllerHandoff(p)).receiptMatched,false);
  const unknown=await verifyControllerHandoff(packet(false));assert.equal(unknown.controlCount,0);assert.equal(unknown.totals.externalControlCents,null);
  assert.equal((await verifyControllerHandoff(packet(true,false,true))).totals.earnedCents,'3200000');
});
test('rejects altered financial totals even with a fresh outer hash, mismatched receipt, missing workpapers and unsupported versions',async()=>{
  const p=packet();await assert.rejects(verifyControllerHandoff(p,'b'.repeat(64)),/receipt checksum/);
  for(const k of ['grossBilledCents','retainedIncludedCents','openDifferenceCents','overbilledCents','controlledPositionCents']){
    await assert.rejects(verifyControllerHandoff(seal({...p,totals:{...p.totals,[k]:'1'}})),/does not reconcile/);
  }
  await assert.rejects(verifyControllerHandoff(seal({...p,workpapers:[]})),/does not reconcile/);
  await assert.rejects(verifyControllerHandoff(seal({...p,format:'unrecognized'})),/Unsupported/);
});
test('detects substituted and duplicate job sources, bad included retainage and altered historical source bytes',async()=>{
  await assert.rejects(verifyControllerHandoff(packet(true,true)),/Invalid signed retainage/);
  let p=packet();p.workpapers[0].billing.items[0].source.grossCents='2500000';await assert.rejects(verifyControllerHandoff(seal(p)),/Checksum mismatch/);
  p=packet();p.workpapers[0].position=seal({...p.workpapers[0].position,jobId:'other-job'});
  await assert.rejects(verifyControllerHandoff(seal(p)),/outside this job/);
  p=packet();await assert.rejects(verifyControllerHandoff(seal({...p,workpapers:[p.workpapers[0],p.workpapers[0]]})),/Duplicate job/);
});
