import test from 'node:test';
import assert from 'node:assert/strict';
import {openMortgageCommand,validMortgageCase,validMortgageOpening,validMortgagePage,validMortgageReport} from '../src/lib/mortgage-case.mjs';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),a='a'.repeat(64),b='b'.repeat(64);
const claim={id:id(1),jobId:id(2),branchId:id(3)};
const initial={id:id(4),checkId:id(5),revision:2,sha256:a,kind:'joint_check',checkReference:'J-004',
  holder:'Mortgage company',checkDate:'2026-11-03',sourceReference:'Check copy 4',faceCents:'30000',releasedCents:'10000',remainingCents:'20000'};
const empty={caseId:null,revision:0,sha256:null,case:null,currentCheck:initial,financialEffect:'none',canOpen:true};
const form={payerName:' Home insurer ',payerSourceReference:' Scan of check face '};
const event={id:id(6),caseId:initial.checkId,claimId:claim.id,jobId:claim.jobId,branchId:claim.branchId,revision:1,previousSha256:null,
  sha256:b,action:'open',actor:'collector',createdAt:'2026-11-05T15:41:00Z',financialEffect:'none',
  data:{payerName:'Home insurer',payerSourceReference:'Scan of check face',heldCheck:initial}};
const opened={caseId:event.caseId,claimId:claim.id,jobId:claim.jobId,branchId:claim.branchId,openedBy:event.actor,openedAt:event.createdAt,...event.data};
test('opening pins the exact observed partial check and records the payer independently of the holder',()=>{
  assert.equal(validMortgageReport(empty,claim,initial),true);
  assert.deepEqual(openMortgageCommand(empty,form),{action:'open',expectedRevision:0,expectedSha256:null,checkRevision:2,checkSha256:a,
    payerName:'Home insurer',payerSourceReference:'Scan of check face'});
  assert.throws(()=>openMortgageCommand(empty,{...form,payerName:' '}));
  assert.throws(()=>openMortgageCommand({...empty,canOpen:false},form));
  assert.equal(validMortgageOpening(event,claim,initial.checkId),true);
  assert.equal(validMortgageOpening({...event,financialEffect:'cash_receipt'},claim,initial.checkId),false);
  assert.equal(validMortgageOpening(event,claim,id(7)),false);
});
test('later releases change current custody while retaining the scope and original opening balance',()=>{
  const later={...initial,id:id(8),revision:3,sha256:b,releasedCents:'30000',remainingCents:'0'};
  const report={...empty,caseId:initial.checkId,revision:1,sha256:b,case:opened,currentCheck:later,canOpen:false};
  assert.equal(validMortgageReport(report,claim,later),true);assert.equal(report.case.heldCheck.remainingCents,'20000');
  for(const change of [{caseId:id(7)},{case:{...opened,branchId:id(9)}},{canOpen:true},{currentCheck:{...later,checkReference:'Other'}},
    {currentCheck:{...later,remainingCents:'1'}},{case:{...opened,heldCheck:{...initial,sha256:b,revision:4}}}])assert.equal(validMortgageReport({...report,...change},claim,later),false);
  assert.equal(validMortgageCase({...opened,heldCheck:{...initial,checkId:id(9)}},claim),false);
  assert.equal(validMortgagePage({items:[opened],nextAfterId:opened.caseId},claim),true);
  assert.equal(validMortgagePage({items:[opened,opened],nextAfterId:null},claim),false);
});
