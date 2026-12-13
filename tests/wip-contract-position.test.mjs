import test from 'node:test';
import assert from 'node:assert/strict';
import {billingsPath} from '../src/lib/wip-billing-reconciliation.mjs';
import {measurementPath} from '../src/lib/wip-earned-work-measurement.mjs';
import {forecastPath} from '../src/lib/wip-forecast.mjs';
import {bridgePath} from '../src/lib/wip-price-bridge.mjs';
import {assignmentsPath} from '../src/lib/wip-policy-assignment.mjs';
import {acceptancePath} from '../src/lib/wip-obligation-acceptance.mjs';
import {positionCommand,validPositionBasis} from '../src/lib/wip-contract-position.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),j={id:id(1),branchId:id(2),customerId:id(3)},day='2026-10-01',h='a'.repeat(64);
const pin=(s,n=1)=>({id:id(n),revision:n,sha256:h,apiPath:s+'/revisions/'+n});
const amounts={earnedCents:'3200000',grossBilledCents:'3500000',retainedIncludedCents:'350000',positionCents:'-300000',overbilledCents:'300000',underbilledCents:'0'};
const data={method:'cost_to_cost',currency:'USD',cutoff:day,billing:pin(billingsPath(j,day)),amounts,earned:{earnedCents:amounts.earnedCents,assignment:pin(assignmentsPath(j)+'/'+day),price:pin(bridgePath(j,day)),
  measurement:pin(measurementPath(j,day),2),forecast:pin(forecastPath(j,day)),acceptanceThroughRevision:null,acceptances:[]}};
const signed=async v=>({...v,sha256:await handoffReportHash(v)});
test('overbilling is measured against cumulative gross including the already held customer retainage',async()=>{
  const candidate=await signed(data);assert.ok(await validPositionBasis(candidate,j,day));
  assert.equal(await validPositionBasis(await signed({...data,amounts:{...amounts,positionCents:'50000',overbilledCents:'0',underbilledCents:'50000'}}),j,day),false);
  assert.equal(positionCommand({canPrepare:true,revision:0,sha256:null,candidate},'prepare','Source register reconciled').candidateSha256,candidate.sha256);
  assert.throws(()=>positionCommand({canReview:true,canAccept:false,pending:pin('')},'accept','A newer basis exists'));
});
test('only uniquely allocated verified customer obligations support point-in-time earnings including a genuine zero',async()=>{
  const earned={...data.earned,measurement:null,forecast:null,acceptanceThroughRevision:2,acceptances:[{...pin(acceptancePath(j,'2026-09-01'),2),code:'ROOF',allocatedCents:'3200000'}]};
  assert.ok(await validPositionBasis(await signed({...data,method:'point_in_time_acceptance',earned}),j,day));
  assert.equal(await validPositionBasis(await signed({...data,method:'point_in_time_acceptance',earned:{...earned,acceptances:[...earned.acceptances,...earned.acceptances]}}),j,day),false);
  assert.ok(await validPositionBasis(await signed({...data,method:'point_in_time_acceptance',earned:{...earned,earnedCents:'0',acceptances:[],acceptanceThroughRevision:0},amounts:{...amounts,earnedCents:'0',positionCents:'-3500000',overbilledCents:'3500000'}}),j,day));
});
