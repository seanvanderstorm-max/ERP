import test from 'node:test';
import assert from 'node:assert/strict';
import {acceptanceCommand,acceptancePath,validAcceptanceView} from '../src/lib/wip-obligation-acceptance.mjs';
import {eventPin} from '../src/lib/collection-applications.mjs';
import {policyPath} from '../src/lib/wip-policy.mjs';
import {obligationPath} from '../src/lib/wip-obligations.mjs';
import {assignmentsPath} from '../src/lib/wip-policy-assignment.mjs';
import {bridgePath} from '../src/lib/wip-price-bridge.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),j={id:id(1),branchId:id(2),customerId:id(3)},day='2026-10-15',h='a'.repeat(64);
const pin=path=>({id:id(4),revision:1,sha256:h,apiPath:path+'/revisions/1'}),assignment=pin(assignmentsPath(j)+'/'+day),pid=id(5),
  policy={...pin(policyPath(j.branchId)+'/'+pid),policyId:pid,method:'point_in_time_acceptance'},obligations=pin(obligationPath(j)),price={...pin(bridgePath(j,day)),closingCents:'10000000',authoritySha256:'b'.repeat(64)};
const obligation={code:'ROOF',title:'Roof',description:'Install the roof.',workCodes:['SCOPE-1']},row={obligation,status:'pending',allocationStatus:'unallocated',active:null,pending:null,allocatedCents:null,canRecord:true,canReview:false};
const r={jobId:j.id,cutoff:day,revision:0,sha256:null,assignment,policy,obligations,price,status:'ready',items:[row],financialEffect:'none',totals:{signedPriceCents:'10000000',verifiedAllocatedCents:'0',unallocatedPriceCents:'10000000'}};
const d={signer:'Customer representative',acceptedDate:'2026-10-12',reference:'Acceptance memo 4',reason:'Owner signed the roof acceptance.',evidence:{kind:'external_reference',reference:'Signed roof acceptance',sha256:h},allocate:false};
const hash=async v=>({...v,sha256:await handoffReportHash(v)});
test('customer signature and price allocation are independent; a dated independent verification is required',async()=>{
  assert.ok(await validAcceptanceView(r,j,day));const command=acceptanceCommand(r,row,'observed',d);assert.equal(command.allocatedCents,null);assert.equal(command.priceRevision,null);
  const priced=acceptanceCommand(r,row,'observed',{...d,allocate:true,amount:'40000',basis:'Attached schedule assigns the roof price.'});assert.equal(priced.allocatedCents,'4000000');
  const common={jobId:j.id,branchId:j.branchId,customerId:j.customerId,cutoff:day,entryCutoff:day,assignment,policy,obligations,obligation,mode:'observed',signer:d.signer,
    acceptedDate:d.acceptedDate,reference:d.reference,evidence:d.evidence,allocationBasis:priced.allocationBasis,allocatedCents:priced.allocatedCents,price,financialEffect:'none',createdAt:day+'T15:30:00Z'};
  const a=await hash({...common,id:id(11),revision:1,previousSha256:null,action:'record_acceptance',target:null,decision:null,reason:d.reason,actor:'field'});
  const observed={...r,revision:1,sha256:a.sha256,items:[{...row,pending:a,canRecord:false,canReview:true}]};assert.ok(await validAcceptanceView(observed,j,day));
  const b=await hash({...common,id:id(12),revision:2,previousSha256:a.sha256,action:'review_acceptance',target:{...eventPin(a),apiPath:acceptancePath(j,day)+'/revisions/1'},decision:'verify',actor:'controller',reason:'Checked signed customer evidence.'});
  const approved={...r,revision:2,sha256:b.sha256,items:[{...row,status:'accepted',allocationStatus:'verified',allocatedCents:'4000000',active:b}],totals:{signedPriceCents:'10000000',verifiedAllocatedCents:'4000000',unallocatedPriceCents:'6000000'}};
  assert.ok(await validAcceptanceView(approved,j,day));assert.equal(await validAcceptanceView({...approved,price:{...price,authoritySha256:'c'.repeat(64)}},j,day),false);
  assert.equal(acceptanceCommand(approved,approved.items[0],'withdraw',d).signer,null);
});
test('dated evidence, pricing bounds and permission checks apply to observations and withdrawals',()=>{
  assert.throws(()=>acceptanceCommand(r,row,'observed',{...d,acceptedDate:'2026-10-16'}));
  assert.throws(()=>acceptanceCommand(r,row,'observed',{...d,allocate:true,amount:'100000.01',basis:'All signed work.'}));
  assert.throws(()=>acceptanceCommand(r,row,'verify',d));assert.throws(()=>acceptanceCommand(r,row,'withdraw',d));
});
