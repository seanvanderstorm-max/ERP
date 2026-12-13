import test from 'node:test';
import assert from 'node:assert/strict';
import {endorsementCommand,validEndorsements} from '../src/lib/mortgage-endorsements.mjs';
import {validMortgageHandoff,validMortgageHistory} from '../src/lib/mortgage-case.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),sha=i=>String(i).repeat(64),day='2026-11-20';
const claim={id:id(1),jobId:id(2),branchId:id(3)},caseId=id(4);
const base={caseId,claimId:claim.id,jobId:claim.jobId,branchId:claim.branchId,createdAt:day,actor:'collector',financialEffect:'none'};
const check={id:id(5),checkId:caseId,revision:1,sha256:sha(6),kind:'joint_check',checkReference:'J-12',holder:'Servicer',checkDate:day,sourceReference:'Front scan',
  faceCents:'12400',releasedCents:'0',remainingCents:'12400'};
const opening={...base,id:id(6),sha256:sha(1),revision:1,previousSha256:null,action:'open',data:{payerName:'Carrier',payerSourceReference:'Check face',heldCheck:check}};
const requirement=(n,ref)=>({...base,id:id(n),sha256:sha(n),revision:n,previousSha256:sha(n-1),action:'require_endorsement',
  data:{payeeId:id(n),payeeName:'Rob Jones',payeeReference:ref,instructionDate:null,instructionSource:'Lender checklist '+ref}});
const east=requirement(2,'East'),west=requirement(3,'West');
const withdraw={...base,id:id(10),sha256:sha(4),revision:4,previousSha256:sha(3),action:'withdraw_endorsement_requirement',
  data:{payeeId:east.id,reason:'No longer required',sourceReference:'Revised checklist',instructionDate:'2026-11-19'}};
const pin=e=>({id:e.id,revision:e.revision,sha256:e.sha256});
const item=e=>({...e.data,requiredBy:e.actor,requiredAt:e.createdAt,status:'outstanding',requirement:pin(e),withdrawal:null});
const removed={...item(east),status:'withdrawn',withdrawal:{reason:withdraw.data.reason,sourceReference:withdraw.data.sourceReference,
  instructionDate:withdraw.data.instructionDate,actor:withdraw.actor,createdAt:withdraw.createdAt,event:pin(withdraw)}};
const endorsements={items:[removed,item(west)],outstandingCount:1};
const c={...base,...opening.data,openedAt:day,openedBy:base.actor,endorsements};
const report={case:c,endorsements,revision:4,sha256:sha(4),canManageEndorsements:true};
test('two identically named payees retain separate references, instructions and outstanding status',()=>{
  assert.ok(validEndorsements(endorsements));
  assert.equal(validEndorsements({...endorsements,outstandingCount:2}),false);
  assert.equal(validEndorsements({items:[removed,removed],outstandingCount:0}),false);
  const form={payeeName:' Named lender ',payeeReference:'',instructionDate:'',instructionSource:' Earlier standing letter '};
  assert.deepEqual(endorsementCommand(report,form,day),{action:'require_endorsement',expectedRevision:4,expectedSha256:sha(4),
    payeeName:'Named lender',payeeReference:null,instructionDate:null,instructionSource:'Earlier standing letter'});
  assert.throws(()=>endorsementCommand(report,{...form,instructionDate:'2026-11-21'},day));
  assert.throws(()=>endorsementCommand(report,withdraw.data,day));
  assert.equal(endorsementCommand(report,{...withdraw.data,payeeId:west.id},day).payeeId,west.id);
});
test('reviewed history and handoff bind requirements and withdrawals to the exact check and retained event chain',()=>{
  const events=[opening,east,west,withdraw],handoff={case:c,currentCheck:check,events};
  assert.ok(validMortgageHistory({items:[...events].reverse(),nextBeforeRevision:null},claim,caseId,5,withdraw.sha256));
  assert.ok(validMortgageHandoff([handoff],claim,[check]));
  assert.equal(validMortgageHandoff([{...handoff,case:{...c,endorsements:{...endorsements,items:[removed,{...item(west),instructionSource:'Another letter'}]}}}],claim,[check]),false);
  assert.equal(validMortgageHandoff([handoff],claim,[{...check,sha256:sha(9)}]),false);
  assert.equal(validMortgageHistory({items:[withdraw,east,opening],nextBeforeRevision:null},claim,caseId,5,withdraw.sha256),false);
});
