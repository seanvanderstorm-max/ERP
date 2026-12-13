import test from 'node:test';
import assert from 'node:assert/strict';
import {availableExceptionKinds,exceptionSourcePath,verifyExceptionPage} from '../src/lib/collection-controller-exceptions.mjs';
import {validReturnRegister,returnCommand} from '../src/lib/held-check-returns.mjs';
import {afterReportedRelease,learnedReleaseDate,validHeldInstrumentTotals,validInstrumentStatus} from '../src/lib/check-instrument-status.mjs';
import {openMortgageCommand,validMortgageOpening} from '../src/lib/mortgage-case.mjs';
import {eventPin} from '../src/lib/collection-applications.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),sha=n=>String(n).repeat(64),claim={id:id(1),jobId:id(2),branchId:id(3)};
const check={id:id(4),checkId:id(5),revision:2,sha256:sha(1),kind:'joint_check',holder:'Lender',sourceReference:'Img A',checkReference:'CHK-9',checkDate:'2026-01-02',faceCents:'100000',remainingCents:'40000',releasedCents:'60000'};
const evidence={kind:'external_reference',reference:'Bank advice #850',sha256:null};
const e={id:id(6),claimId:claim.id,checkId:check.checkId,jobId:claim.jobId,branchId:claim.branchId,actor:'desk',action:'record_return',
  revision:1,previousSha256:null,createdAt:'2026-01-20T14:00:00Z',data:{check,returnDate:'2026-01-14',returnedBy:'Partner Bank',reason:'Unpaid instrument',sourceReference:'Notice A',evidence},financialEffect:'none',sha256:sha(2)};
const active={...e.data,event:eventPin(e)},report={check,revision:1,sha256:e.sha256,active,events:[e],canManage:true,financialEffect:'none'};
test('returns retain face and source, support a reasoned correction tied to the original receipt',()=>{
  assert.ok(validReturnRegister(report,claim,check));
  const cmd=returnCommand(report,{action:'void_return',returnSha256:e.sha256,reason:'Wrong notice',sourceReference:'Correction A',evidence});
  assert.equal(cmd.expectedSha256,e.sha256);
  const correction={...e,id:id(8),action:'void_return',revision:2,previousSha256:e.sha256,sha256:sha(3),data:{check,original:active.event,reason:cmd.reason,sourceReference:cmd.sourceReference,evidence}};
  const corrected={...report,revision:2,sha256:correction.sha256,active:null,events:[e,correction]};
  assert.ok(validReturnRegister(corrected,claim,check));assert.equal(validReturnRegister({...corrected,active},claim,check),false);
  assert.equal(validReturnRegister({...report,active:{...active,check:{...check,faceCents:'40000'}}},claim,check),false);
  assert.throws(()=>returnCommand(report,{...cmd,returnSha256:sha(9)}));assert.equal(validReturnRegister(corrected,{...claim,branchId:id(17)},check),false);
});
test('bank-returned held balances reconcile with overlapping stop notices and previously released funds',()=>{
  const returned={status:'returned',stop:null,replacement:null,availableCents:'0',disputedCents:'0',supersededCents:'0',returnedHeldCents:'40000',returnedCheck:active};
  assert.ok(validInstrumentStatus(returned,check));assert.equal(validInstrumentStatus({...returned,returnedHeldCents:'100000'},check),false);
  const group={items:[check],instrumentStatuses:{[check.checkId]:returned},availableCents:'0',disputedCents:'0',supersededCents:'0',returnedHeldCents:'40000'},receipts=new Map([[check.checkId,active]]);
  assert.ok(validHeldInstrumentTotals(group,[],receipts));assert.equal(validHeldInstrumentTotals(group,[]),false);
  const applied=afterReportedRelease(returned,{...check,revision:3,remainingCents:'0',releasedCents:'100000',sha256:sha(7)});
  assert.equal(applied.returnedHeldCents,'0');assert.equal(applied.returnedCheck.check.faceCents,'100000');assert.equal(applied.availableCents,'0');
  const stop={status:'recorded',voided:null,instrument:check,stopDate:'2026-01-13',reason:'Stop notice',evidence,actor:'desk',createdAt:e.createdAt,event:{...active.event,id:id(7)}};
  const overlapping={...returned,stop,disputedCents:'40000',returnedHeldCents:'0'};
  assert.ok(validInstrumentStatus(overlapping,check));assert.throws(()=>learnedReleaseDate(overlapping,'2026-01-13','2026-01-21','2026-01-21'),/stop/);
  assert.throws(()=>learnedReleaseDate(returned,'2026-01-14','2026-01-21','2026-01-21'),/return/);
  assert.deepEqual(learnedReleaseDate(returned,'2026-01-13','2026-01-21','2026-01-21'),{learnedDate:'2026-01-21'});
});
test('fully released check may only start a retrospective case when its source captures that purpose',()=>{
  const fully={...check,remainingCents:'0',releasedCents:check.faceCents},r={canOpen:false,canOpenForReconciliation:true,case:null,currentCheck:fully};
  const cmd=openMortgageCommand(r,{payerName:'Insurer',payerSourceReference:'Original check'});
  const opened={...e,action:'open',caseId:check.checkId,data:{payerName:cmd.payerName,payerSourceReference:cmd.payerSourceReference,purpose:cmd.purpose,heldCheck:fully}};
  assert.equal(cmd.purpose,'reconcile_prior_release');assert.ok(validMortgageOpening(opened,claim,check.checkId));
  assert.equal(validMortgageOpening({...opened,data:{...opened.data,purpose:undefined}},claim,check.checkId),false);
});
test('controller queue checks each permitted source and stable date ordering within a branch',()=>{
  const ctx={branchIds:[claim.branchId],grants:['jobs:read','claims:read','claim-collections:read']};
  const f={branchId:claim.branchId,kind:'all'},row={kind:'returned_check',jobId:claim.jobId,claimId:claim.id,recordId:check.checkId,jobName:'Plaza',jobNumber:'R1',title:'CHK-9',
    sourceDate:e.data.returnDate,sourceReference:'Notice A',actionId:e.id,source:eventPin(e),amountCents:check.faceCents};
  row.apiPath=exceptionSourcePath(row);
  const page={...f,availableKinds:availableExceptionKinds(ctx),items:[row],nextCursor:null,financialEffect:'none'};
  assert.ok(verifyExceptionPage(page,f,25,null,ctx));assert.equal(verifyExceptionPage({...page,availableKinds:[...page.availableKinds,'unmatched_carrier_approval']},f,25,null,ctx),false);
  for(const change of [{apiPath:'/wrong'},{actionId:id(9)},{amountCents:'0'},{branchId:id(9)}])assert.equal(verifyExceptionPage({...page,items:[{...row,...change}]},f,25,null,ctx),false);
  assert.equal(verifyExceptionPage({...page,items:[row,row]},f,25,null,ctx),false);
});
