import test from 'node:test';
import assert from 'node:assert/strict';
import {billingsPath} from '../src/lib/wip-billing-reconciliation.mjs';
import {jobBasePath} from '../src/lib/wip-contract-facts.mjs';
import {treatmentCommand,validTreatment,validTreatmentView} from '../src/lib/wip-customer-retainage-treatment.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),j={id:id(1),branchId:id(2),customerId:id(3)},day='2026-10-01',h='d'.repeat(64);
const pin=(n,p)=>({id:id(n),revision:n,sha256:h,apiPath:p+'/revisions/'+n}),base={...pin(2,jobBasePath(j)),contractReference:'W-19',signedDate:day,originalAmountCents:'10000000'},billing=pin(1,billingsPath(j,day));
const totals={invoiceGrossCents:'3800000',creditGrossCents:'-200000',reversalGrossCents:'-100000',grossBilledCents:'3500000',retainedIncludedCents:'350000',taxCents:'0',netDueBeforePaymentsCents:'3150000'};
const view={jobId:j.id,cutoff:day,revision:0,sha256:null,billing,base,totals,latest:null,latestRestricted:false,sourceCurrent:false,canSave:true,financialEffect:'none'};
const d={treatment:'included_in_gross',locator:'§5',wording:'The owner holds ten percent of accrued billings.',compare:true,date:day,reference:'Cert A',held:'3000',reason:'',evidence:{kind:'external_reference',reference:'Retained certificate',sha256:h}};
const sign=async data=>({...data,sha256:await handoffReportHash(data)});
test('included retainage affects the comparison and does not increase gross billed',async()=>{
  assert.ok(await validTreatmentView(view,j,day));const command=treatmentCommand(view,d);
  const e={id:id(77),jobId:j.id,branchId:j.branchId,customerId:j.customerId,cutoff:day,revision:1,previousSha256:null,actor:'Controller',createdAt:day+'T18:00:00Z',action:command.action,
    base,billing,treatment:d.treatment,locator:d.locator,wording:d.wording,certificate:command.certificate,reason:null,amounts:{grossBilledCents:'3500000',retainedIncludedCents:'350000',billedExcludingRetainageCents:'3150000',retainageAddedCents:'0',certificateDifferenceCents:'50000'},
    exceptions:['certificate_difference'],financialEffect:'none'};
  assert.ok(await validTreatment(await sign(e),j,day));assert.equal(await validTreatment(await sign({...e,amounts:{...e.amounts,retainageAddedCents:'350000'}}),j,day),false);
  const silent={...e,treatment:'not_stated',certificate:null,amounts:{...e.amounts,certificateDifferenceCents:null},exceptions:['contract_silent']};assert.ok(await validTreatment(await sign(silent),j,day));
  assert.ok(await validTreatment(await sign({...silent,treatment:'no_retainage',exceptions:['contract_disallows_hold']}),j,day));
  assert.equal(await validTreatment(await sign({...silent,amounts:{...silent.amounts,certificateDifferenceCents:'0'}}),j,day),false);
});
test('a selected certificate needs actual dated evidence; a missing certificate remains unknown',()=>{
  assert.throws(()=>treatmentCommand(view,{...d,date:'2026-10-02'}));assert.throws(()=>treatmentCommand(view,{...d,held:'x'}));
  assert.equal(treatmentCommand(view,{...d,compare:false}).certificate,null);assert.throws(()=>treatmentCommand({...view,canSave:false},d));
});
