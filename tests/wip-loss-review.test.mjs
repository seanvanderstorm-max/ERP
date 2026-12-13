import test from 'node:test';
import assert from 'node:assert/strict';
import {eventPin} from '../src/lib/collection-applications.mjs';
import {lossCommand,lossPath,validLossQueue,verifiedLossReview} from '../src/lib/wip-loss-review.mjs';
import {forecastPath} from '../src/lib/wip-forecast.mjs';
import {assignmentsPath} from '../src/lib/wip-policy-assignment.mjs';
import {bridgePath} from '../src/lib/wip-price-bridge.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),j={id:id(1),branchId:id(2),customerId:id(3)},day='2026-10-01',h='a'.repeat(64);
const pin=(n,p)=>({id:id(n),revision:n,sha256:h,apiPath:p+'/revisions/'+n}),position={cutoff:day,price:pin(1,bridgePath(j,day)),forecast:pin(2,forecastPath(j,day)),
  assignment:pin(1,assignmentsPath(j)+'/'+day),scope:{job:'available',claim:'available',external:'available'},priceCents:'10000000',forecastCents:'12000000',marginCents:'-2000000'};
const evidence={kind:'external_reference',reference:'Controller handoff',sha256:h},d={owner:'Controller',routedDate:day,dueDate:'2026-10-07',reviewDate:day,treatment:'monitor_loss',reason:'Monitor the overrun.',evidence};
const r={jobId:j.id,cutoff:day,revision:0,sha256:null,candidate:{...position,exposureCents:'2000000'},candidateState:'available',items:[],canRoute:true,canReview:false,financialEffect:'none'};
const hash=async v=>({...v,sha256:await handoffReportHash(v)});
test('independent loss disposition stays pinned to original price and forecast after margins recover',async()=>{
  assert.ok(await verifiedLossReview(r,j,day));const command=lossCommand(r,'route_loss',null,d,day);assert.equal(command.priceRevision,1);assert.equal(command.forecastRevision,2);
  const common={jobId:j.id,branchId:j.branchId,customerId:j.customerId,cutoff:day,position,exposureCents:'2000000',reason:d.reason,evidence,owner:d.owner,routedDate:day,dueDate:d.dueDate,
    financialEffect:'none',createdAt:day+'T17:00:00Z',lossId:id(6)};
  const a=await hash({...common,id:id(6),revision:1,previousSha256:null,actor:'estimator',action:'route_loss',target:null,treatment:null,reviewDate:null});
  const target={...eventPin(a),apiPath:lossPath(j,day)+'/revisions/1'};
  const b=await hash({...common,id:id(7),revision:2,previousSha256:a.sha256,actor:'controller',action:'review_loss',target,treatment:d.treatment,reviewDate:day});
  const view={...r,candidate:{...position,forecastCents:'8000000',marginCents:'2000000',exposureCents:'0'},items:[{lossId:a.id,status:'reviewed',routing:a,review:b}],canRoute:false,revision:2,sha256:b.sha256};
  assert.ok(await verifiedLossReview(view,j,day));assert.equal(await verifiedLossReview({...view,candidate:{...view.candidate,exposureCents:'2000000'}},j,day),false);
  assert.equal(await verifiedLossReview({...view,items:[{...view.items[0],review:await hash({...common,id:id(7),revision:2,previousSha256:a.sha256,actor:a.actor,action:'review_loss',target,treatment:d.treatment,reviewDate:day})}]},j,day),false);
});
test('loss queue uses the exact branch job source and preserves signed exposure and review gates',()=>{
  const row={lossId:id(6),jobId:j.id,status:'open',owner:d.owner,cutoff:day,apiPath:lossPath(j,day),exposureCents:'2000000',source:pin(1,lossPath(j,day))};
  assert.ok(validLossQueue({items:[row],nextAfterId:null},j.branchId,'open',null));
  assert.equal(validLossQueue({items:[{...row,apiPath:'/other'}],nextAfterId:null},j.branchId,'open',null),false);
  assert.throws(()=>lossCommand(r,'review_loss',{...row,routedDate:day},d,day));assert.throws(()=>lossCommand(r,'route_loss',null,{...d,dueDate:'2026-09-30'},day));
});
