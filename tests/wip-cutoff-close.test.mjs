import test from 'node:test';
import assert from 'node:assert/strict';
import {closeCommand,closePath,validCloseBasis,validCutoffCloseEvent} from '../src/lib/wip-cutoff-close.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),j={id:id(1),customerId:id(2),branchId:id(3)},date='2026-01-04',root='/v1/jobs/'+j.id+'/wip-workpaper/',h='a'.repeat(64);
const pin=(path,n=1)=>({id:id(n),revision:n,sha256:h,apiPath:path+'/revisions/'+n});
const p=root+'positions/'+date,billing=root+'billings/'+date,sign=async v=>({...v,sha256:await handoffReportHash(v)});
const closed={jobId:j.id,cutoff:date,currency:'USD',position:pin(p,2),billing:pin(billing),price:pin(root+'price-bridges/'+date),rollforward:pin(p+'/rollforward'),forecast:pin(root+'forecasts/'+date),measurement:pin(root+'measurements/'+date,2),
  acceptances:[],control:null,controlStatus:'missing',retainage:null,openItems:[],figures:{earnedCents:'3200000',grossBilledCents:'3500000',retainedIncludedCents:'350000',billedExcludingRetainageCents:'3150000',
  positionCents:'-300000',overbilledCents:'300000',underbilledCents:'0',externalControlCents:null,differenceCents:null,openDifferenceCents:'0'}};
test('freeze figures reproduce an original without an external control and preserve later sourced differences',async()=>{
  assert.ok(await validCloseBasis(await sign(closed),j,date));
  const later={...closed,control:pin(p+'/control',2),controlStatus:'accepted',figures:{...closed.figures,externalControlCents:'-301537',differenceCents:'1537'}};
  assert.ok(await validCloseBasis(await sign(later),j,date));
  assert.equal(await validCloseBasis(await sign({...later,figures:{...later.figures,differenceCents:'-1537'}}),j,date),false);
  assert.equal(await validCloseBasis(await sign({...closed,billing:pin('/v1/jobs/'+id(8)+'/wip-workpaper/billings/'+date)}),j,date),false);
});
test('a successor must identify prior close evidence on this exact cutoff',async()=>{
  const e={id:id(9),revision:6,jobId:j.id,branchId:j.branchId,customerId:j.customerId,cutoff:date,action:'review_close',decision:'accept',reason:'Reviewed corrected book control.',actor:'reviewer',createdAt:'2026-01-06T14:00:00Z',previousSha256:h,
    candidate:await sign(closed),target:pin(closePath(j,date),5),priorClose:pin(closePath(j,date),2),reopen:pin(closePath(j,date),4),financialEffect:'none'};
  assert.ok(await validCutoffCloseEvent(await sign(e),j,date));
  assert.equal(await validCutoffCloseEvent(await sign({...e,priorClose:pin(closePath(j,'2025-12-31'),2)}),j,date),false);
});
test('independent reopening binds the request and frozen edition and permits a return while fresh approval is unavailable',()=>{
  const frozen=pin(closePath(j,date),2),pending={...pin(closePath(j,date),3),action:'request_reopen'};
  const v={revision:2,sha256:h,canRequestReopen:true,frozen};
  assert.equal(closeCommand(v,'request_reopen',null,'Correct signed report.').targetId,frozen.id);
  const r={...v,canReview:true,canAccept:false,pending};
  assert.throws(()=>closeCommand(r,'review_reopen','accept','Approve.'));
  assert.equal(closeCommand(r,'review_reopen','return','Clarify the source.').targetId,pending.id);
});
