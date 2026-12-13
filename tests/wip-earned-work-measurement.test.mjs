import test from 'node:test';
import assert from 'node:assert/strict';
import {eventPin} from '../src/lib/collection-applications.mjs';
import {ceilingPath,measurementCommand,measurementPath,rawEarned,validMeasuredBasis,validMeasurementView} from '../src/lib/wip-earned-work-measurement.mjs';
import {ceilingCommand,validCeilingView} from '../src/lib/wip-completion-ceiling.mjs';
import {basisAssessmentPath} from '../src/lib/wip-forecast-cost-basis.mjs';
import {classPath} from '../src/lib/wip-cost-classification.mjs';
import {forecastPath} from '../src/lib/wip-forecast.mjs';
import {bridgePath} from '../src/lib/wip-price-bridge.mjs';
import {assignmentsPath} from '../src/lib/wip-policy-assignment.mjs';
import {policyPath} from '../src/lib/wip-policy.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),j={id:id(1),branchId:id(2),customerId:id(3)},day='2026-10-01',hash='a'.repeat(64);
const sign=async data=>({...data,sha256:await handoffReportHash(data)});
const pin=(p,n=1)=>({id:id(n),revision:n,sha256:hash,apiPath:p+'/revisions/'+n});
const pos={cutoff:day,price:pin(bridgePath(j,day)),forecast:pin(forecastPath(j,day)),assignment:pin(assignmentsPath(j)+'/'+day),scope:{job:'available',claim:'available',external:'available'},priceCents:'10000000',forecastCents:'8000000',marginCents:'2000000'};
const basis={position:pos,policy:{...pin(policyPath(j.branchId)+'/'+id(51)),policyId:id(51)},classification:pin(classPath(j,day)),adjustment:null,basisPath:basisAssessmentPath(j,day,1),eligibleActualCents:'3200000',eligibleForecastCents:'8000000',
  status:'available',rawProgressBasisPoints:'4000',rawEarnedCents:'4000000',earnedCents:'4000000',prior:null,priorEarnedCents:'0',adjustmentCents:'4000000',exceptions:[]};
const view={jobId:j.id,cutoff:day,revision:0,sha256:null,candidateState:'available',items:[],pending:null,accepted:null,canPrepare:true,canReview:false,canAccept:false,financialEffect:'none'};
test('a revised cost forecast remeasures cumulative earning and retains its independent previous baseline',async()=>{
  const initial=await sign(basis),r={...view,candidate:initial};assert.ok(await validMeasurementView(r,j,day));
  assert.equal(measurementCommand(r,'prepare','Original signed estimate').candidateSha256,initial.sha256);
  const shared={jobId:j.id,branchId:j.branchId,customerId:j.customerId,cutoff:day,data:initial,reason:'Controller review',financialEffect:'none',createdAt:day+'T21:00:00Z'};
  const a=await sign({...shared,id:id(18),actor:'Estimator',revision:1,previousSha256:null,action:'prepare_measurement',decision:null,target:null});
  const b=await sign({...shared,id:id(19),actor:'Controller',revision:2,previousSha256:a.sha256,action:'review_measurement',decision:'accept',target:{...eventPin(a),apiPath:measurementPath(j,day)+'/revisions/1'}});
  const next={...basis,position:{...pos,forecast:pin(forecastPath(j,day),2),forecastCents:'10000000',marginCents:'0'},eligibleForecastCents:'10000000',basisPath:basisAssessmentPath(j,day,2),rawProgressBasisPoints:'3200',rawEarnedCents:'3200000',earnedCents:'3200000',
    prior:{...eventPin(b),apiPath:measurementPath(j,day)+'/revisions/2'},priorEarnedCents:'4000000',adjustmentCents:'-800000'};
  assert.ok(await validMeasurementView({...r,revision:2,sha256:b.sha256,accepted:b,items:[a,b],candidate:await sign(next)},j,day));
  assert.equal(await validMeasuredBasis(await sign({...next,adjustmentCents:'800000'}),j,day),false);
  assert.throws(()=>measurementCommand({...r,pending:a,canReview:true,canAccept:false},'accept','New forecast'));
  assert.equal(measurementCommand({...r,pending:a,canReview:true},'return','New forecast').targetSha256,a.sha256);
});
test('the uncapped calculation never earns excess automatically, and currency rounds once at the final cent',async()=>{
  const high={...basis,eligibleActualCents:'8400000',status:'ceiling_review_required',rawProgressBasisPoints:'10500',rawEarnedCents:'10500000',earnedCents:null,adjustmentCents:null};
  assert.ok(await validMeasuredBasis(await sign(high),j,day));
  assert.equal(await validMeasuredBasis(await sign({...high,earnedCents:'10500000'}),j,day),false);
  assert.equal(rawEarned('10000','1','3'),'3333');assert.equal(rawEarned('3','1','2'),'2');assert.equal(rawEarned('5','1','0'),null);
});
test('a negative signed price or zero approved denominator leaves earned work unavailable',async()=>{
  const blocked={...basis,status:'unusable_basis',rawEarnedCents:null,earnedCents:null,adjustmentCents:null,exceptions:[{code:'negative_signed_price_review',message:'Review signed deduction.',severity:'blocking'}],
    position:{...pos,priceCents:'-25000',marginCents:'-8025000'}};
  assert.ok(await validMeasuredBasis(await sign(blocked),j,day));assert.equal(await validMeasuredBasis(await sign({...blocked,rawProgressBasisPoints:'0'}),j,day),false);
  const zero={...blocked,position:pos,eligibleForecastCents:'0',rawProgressBasisPoints:null,exceptions:[{code:'zero_eligible_forecast',message:'No denominator.',severity:'blocking'}]};
  assert.ok(await validMeasuredBasis(await sign(zero),j,day));assert.equal(await validMeasuredBasis(await sign({...zero,earnedCents:'0'}),j,day),false);
});
test('only the independent decision on the exact sources supports the signed ceiling',async()=>{
  const position={...pos,forecastCents:'2000000',marginCents:'8000000'},candidate=await sign({position,policy:basis.policy,classification:basis.classification,adjustment:null,
    eligibleActualCents:'3200000',eligibleForecastCents:'2000000',rawProgressBasisPoints:'16000',rawEarnedCents:'16000000',excessActualCents:'1200000',excessEarnedCents:'6000000',ceilingCents:position.priceCents});
  const current={jobId:j.id,cutoff:day,revision:0,sha256:null,items:[],current:null,candidateState:'available',candidate,canDecide:true,financialEffect:'none'};
  assert.ok(await validCeilingView(current,j,day));
  const decision={decision:'apply_contract_ceiling',date:day,reason:'Confirmed signed ceiling in section 4',evidence:{kind:'external_reference',reference:'Owner-signed work order',sha256:hash}};
  const cmd=ceilingCommand(current,decision,day);assert.equal(cmd.candidateSha256,candidate.sha256);assert.throws(()=>ceilingCommand({...current,canDecide:false},decision,day));
  const e=await sign({id:id(12),revision:1,previousSha256:null,branchId:j.branchId,customerId:j.customerId,jobId:j.id,cutoff:day,actor:'Controller',action:cmd.action,decision:cmd.decision,decisionDate:day,
    reason:cmd.reason,evidence:cmd.evidence,createdAt:day+'T18:15:00Z',data:candidate,financialEffect:'none'});
  assert.ok(await validCeilingView({...current,current:e,items:[e],revision:1,sha256:e.sha256},j,day));
  const capped={...basis,position,eligibleForecastCents:'2000000',rawProgressBasisPoints:'16000',rawEarnedCents:'16000000',earnedCents:'10000000',adjustmentCents:'10000000',
    exceptions:[{code:'completion_ceiling_applied',message:'Signed ceiling approved.'}],ceiling:{...eventPin(e),apiPath:ceilingPath(j,day)+'/revisions/1',decision:e.decision,decisionDate:day}};
  assert.ok(await validMeasuredBasis(await sign(capped),j,day));assert.equal(await validMeasuredBasis(await sign({...capped,earnedCents:'16000000'}),j,day),false);
  assert.equal(await validMeasuredBasis(await sign({...capped,ceiling:{...capped.ceiling,decision:'revise_forecast'}}),j,day),false);
  assert.equal(await validCeilingView({...current,candidate:{...candidate,excessActualCents:'0'}},j,day),false);
  const {sha256,...data}=candidate;
  const noPrice=await sign({...data,position:{...position,priceCents:'0',marginCents:'-2000000'},rawEarnedCents:'0',excessEarnedCents:'0',ceilingCents:'0'});
  assert.ok(await validCeilingView({...current,candidate:noPrice},j,day));
});
