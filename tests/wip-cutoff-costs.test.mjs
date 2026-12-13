import test from 'node:test';
import assert from 'node:assert/strict';
import {validCutoffPage} from '../src/lib/wip-cutoff-costs.mjs';
import {costSourcePath} from '../src/lib/wip-cost-inventory.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),job={id:id(1),branchId:id(2),customerId:id(3)},h='a'.repeat(64),h2='b'.repeat(64),cut='2026-10-31',through='2026-11-10';
const ext={id:id(5),sourceId:id(5),revision:2,sourceKind:'external_cost',sha256:h,economicKey:h,jobId:job.id,customerId:job.customerId,vendorName:'Supply',reference:'INV-72',lineReference:'M',
  amountCents:'30000',accountingDate:'2026-11-01',serviceDate:null,category:'materials',evidenceKind:'invoice',bookStatus:'externally_recorded',apiPath:costSourcePath(job)+'/'+id(5)+'/revisions/2'};
const native={...ext,id:id(6),sourceId:id(6),sourceKind:'native_cost',sha256:h2,category:'material',lineKey:'M',bookStatus:'unconfirmed',serviceDate:cut,apiPath:'/v1/jobs/'+job.id+'/wip-workpaper/native-cost-sources/'+id(6)+'/revisions/2/lines/M'};
const row={key:h,status:'earlier_service',source:ext,reports:[ext,native],serviceDate:cut,servicePeriod:'2026-10',accountingDate:ext.accountingDate,accountingPeriod:'2026-11',
  amountCents:ext.amountCents,bookStatus:ext.bookStatus,selectedInCutoff:null,reason:'Late accounting date with separately evidenced service.'};
const totals={earlierServiceCount:1,unknownServiceDateCount:0,conflictingEvidenceCount:0,externallyRecordedCents:'30000',nativeOnlyCents:'0'};
const r={jobId:job.id,cutoff:cut,throughDate:through,scope:{native:'available',external:'available'},items:[row],nextAfterKey:null,totals,financialEffect:'none'};
test('a corroborating source can establish earlier service without counting both representations',()=>{
  assert.ok(validCutoffPage(r,job,cut,through,null,25));assert.equal(validCutoffPage({...r,totals:{...totals,nativeOnlyCents:'30000'}},job,cut,through,null,25),false);
  assert.equal(validCutoffPage({...r,items:[{...row,servicePeriod:'2026-11'}]},job,cut,through,null,25),false);
});
test('a physical delivery does not establish service; conflicting dates have no confirmed total',()=>{
  const n={...native,serviceDate:null,deliveryDate:cut},unknown={...row,status:'unknown_service_date',serviceDate:null,servicePeriod:null,source:n,reports:[n],bookStatus:n.bookStatus};
  const t={...totals,earlierServiceCount:0,unknownServiceDateCount:1,externallyRecordedCents:'0'};
  assert.ok(validCutoffPage({...r,items:[unknown],totals:t},job,cut,through,null,25));
  const conflict={...row,status:'conflicting_evidence',source:null,reports:[native,{...ext,serviceDate:'2026-11-01'}],serviceDate:null,servicePeriod:null,amountCents:null,bookStatus:null};
  assert.ok(validCutoffPage({...r,items:[conflict],totals:{...t,unknownServiceDateCount:0,conflictingEvidenceCount:1}},job,cut,through,null,25));
});
