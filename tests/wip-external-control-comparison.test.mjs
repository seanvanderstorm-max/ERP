import test from 'node:test';
import assert from 'node:assert/strict';
import {controlAmounts,controlCommand,validControlEvent} from '../src/lib/wip-external-control-comparison.mjs';
import {positionPath} from '../src/lib/wip-contract-position.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),j={id:id(1),branchId:id(2),customerId:id(3)},day='2026-10-01',h='a'.repeat(64);
const pos={id:id(4),revision:2,sha256:h,apiPath:positionPath(j,day)+'/revisions/2'};
const r={position:pos,positionCents:'-300000',cutoff:day,revision:0,sha256:null,canRecord:true};
const d={sourceSystem:'QuickBooks',accountReference:'TX',reportReference:'WIP 10-1',throughDate:day,reportDate:day,signConvention:'overbilling_positive',amount:'3015.37',reason:'Month-end trial balance',evidence:{kind:'external_reference',reference:'GL extract',sha256:h}};
const sign=async v=>({...v,sha256:await handoffReportHash(v)});
test('the books retain their source sign, with a cent-precise normalized comparison',async()=>{
  const {action,expectedRevision,expectedSha256,positionRevision,positionSha256,reason,...control}=controlCommand(r,d,'record',day);
  const amounts=controlAmounts('-300000','301537','overbilling_positive');assert.deepEqual(amounts,{roofUsPositionCents:'-300000',normalizedExternalCents:'-301537',differenceCents:'1537'});
  const e={id:id(5),jobId:j.id,branchId:j.branchId,customerId:j.customerId,revision:1,previousSha256:null,createdAt:day+'T17:00:00Z',actor:'Controller',cutoff:day,
    position:pos,action,control,amounts,reason,decision:null,target:null,financialEffect:'none'};
  assert.ok(await validControlEvent(await sign(e),j,day));assert.equal(await validControlEvent(await sign({...e,amounts:{...amounts,differenceCents:'-1537'}}),j,day),false);
  assert.equal(await validControlEvent(await sign({...e,control:{...control,signConvention:'underbilling_positive'}}),j,day),false);
  assert.deepEqual(controlAmounts('0','0','overbilling_positive'),{roofUsPositionCents:'0',normalizedExternalCents:'0',differenceCents:'0'});
});
test('controls are for the selected cutoff, report day and independently reviewable position',()=>{
  assert.throws(()=>controlCommand(r,{...d,reportDate:'2026-09-30'},'record',day));assert.throws(()=>controlCommand(r,{...d,throughDate:'2026-09-30'},'record',day));
  assert.throws(()=>controlCommand({...r,position:null},d,'record',day));assert.throws(()=>controlCommand({...r,canReview:true,canAccept:false,pending:pos},d,'accept',day));
  assert.equal(controlCommand({...r,canReview:true,canAccept:false,pending:pos},d,'return',day).targetId,pos.id);
});
