import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyAuthorityReconciliation} from '../src/lib/amendment-authority-reconciliation.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const h='a'.repeat(64),claim={id:'cl',jobId:'job',branchId:'branch'};
const edition=(revision)=>({id:'e'+revision,revision,sha256:h,supplementId:'sup',title:'Scope'});
const source=(r,approved,included)=>({supplementEdition:edition(r),amendmentIds:[],customerSignedAllocationCents:'0',
  determination:{id:'d',revision:1,sha256:h,approvedCents:approved,requestedCents:'9000'},includedInTotals:included,
  lineBreakdownStatus:'unitemized',matchedCarrierApprovalCents:'0',unmatchedCarrierApprovalCents:approved});
const body={claimId:'cl',jobId:'job',branchId:'branch',amendments:[],carrierSources:[source(1,'5100',false),source(2,'5800',true)],
  totals:{proposedCents:'0',carrierApprovedCents:'5800',customerSignedCents:'0'},handoff:{billingAuthorizedChangeCents:'0',wipAuthorizedChangeCents:'0',
    carrierApprovedOutsideSignedBasisCents:'5800',financialEffect:'none'}};
const sign=async value=>({...value,sha256:await handoffReportHash(value)});
test('an unitemized carrier decision can exist before any customer authority; an older edition is counted only in history',async()=>{
  const report=await sign(body);assert.equal(await verifyAuthorityReconciliation(report,claim),report);
  for(const patch of [{carrierSources:[source(1,'5100',true),source(2,'5800',true)]},{totals:{...body.totals,customerSignedCents:'5800'}},
    {handoff:{...body.handoff,billingAuthorizedChangeCents:'5800'}}])
    await assert.rejects(verifyAuthorityReconciliation(await sign({...body,...patch}),claim));
  await assert.rejects(verifyAuthorityReconciliation({...report,sha256:'b'.repeat(64)},claim));
});
test('supports negative proposed changes, absent carrier authority and zero signed balances independently',async()=>{
  const a={amendmentId:'am',title:'Deduct repairs',revision:2,sha256:h,supplementEdition:edition(3),decisionStatus:'pending',
    proposed:{id:'p',revision:2,sha256:h,netChangeCents:'-1000',additionsCents:'0',deductionsCents:'1000',alternatesCents:'2500'},
    effectiveAuthority:null,latestAuthority:null,pendingInstrument:null};
  const c={supplementEdition:edition(3),amendmentIds:['am'],customerSignedAllocationCents:'0',determination:null,includedInTotals:false,
    lineBreakdownStatus:'no_determination',matchedCarrierApprovalCents:null,unmatchedCarrierApprovalCents:null};
  const report=await sign({...body,amendments:[a],carrierSources:[...body.carrierSources,c],totals:{...body.totals,proposedCents:'-1000'}});
  assert.ok(await verifyAuthorityReconciliation(report,claim));
});
