import test from 'node:test';
import assert from 'node:assert/strict';
import {endorsementEvidenceCommand,validEndorsements} from '../src/lib/mortgage-endorsements.mjs';
import {validMortgageChange} from '../src/lib/mortgage-case.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),sha=n=>String(n).repeat(64),today='2026-11-20';
const claim={id:id(1),jobId:id(2),branchId:id(3)},caseId=id(4);
const payee=n=>({payeeId:id(n),payeeName:n===10?'Lender Corp':'Homeowner',payeeReference:null,instructionDate:null,instructionSource:'Letter 2',
  requiredBy:'operator',requiredAt:today,requirement:{id:id(n),revision:n-8,sha256:sha(2)},withdrawal:null,status:'outstanding'});
const first=payee(10),second=payee(11),report={case:{heldCheck:{checkDate:'2026-11-15'}},caseId,revision:3,sha256:sha(3),canManageEndorsements:true};
const draft={signerName:' Corporate officer ',signerCapacity:'Underwriter',endorsementDate:'2026-11-17',evidence:{kind:'external_reference',reference:' Check reverse ',sha256:''}};
test('records an actual signer, capacity, independent evidence and a date between issuance and today',()=>{
  const cmd=endorsementEvidenceCommand(report,first,draft,today);
  assert.deepEqual(cmd,{action:'record_endorsement',payeeId:first.payeeId,expectedRevision:3,expectedSha256:sha(3),requirementSha256:sha(2),
    signerName:'Corporate officer',signerCapacity:'Underwriter',endorsementDate:'2026-11-17',evidence:{kind:'external_reference',reference:'Check reverse',sha256:null}});
  for(const bad of [{signerCapacity:''},{endorsementDate:'2026-11-14'},{endorsementDate:'2026-11-21'},{evidence:{...draft.evidence,sha256:'short'}}]){
    assert.throws(()=>endorsementEvidenceCommand(report,first,{...draft,...bad},today));
  }
  const file={kind:'job_document',documentId:id(60),versionId:id(61),sha256:sha(1)};
  assert.equal(endorsementEvidenceCommand(report,second,{...draft,signerName:' Homeowner ',signerCapacity:'',evidence:file},today).evidence,file);
});
test('endorsing and retracting one requirement leaves the other named payee outstanding',()=>{
  const {action,expectedSha256,expectedRevision,...data}=endorsementEvidenceCommand(report,first,draft,today);
  const receipt={action,id:id(13),caseId,jobId:claim.jobId,claimId:claim.id,branchId:claim.branchId,sha256:sha(4),revision:4,previousSha256:sha(3),actor:'operator',createdAt:today,financialEffect:'none',data};
  assert.ok(validMortgageChange(receipt,claim,caseId));
  const observed={...data,event:{id:receipt.id,revision:4,sha256:sha(4)},actor:'operator',createdAt:today};
  const endorsed={...first,status:'endorsed',endorsement:observed};
  assert.ok(validEndorsements({items:[endorsed,second],outstandingCount:1}));
  assert.equal(validEndorsements({items:[{...endorsed,endorsement:{...observed,payeeId:second.payeeId}},second],outstandingCount:1}),false);
  assert.equal(validEndorsements({items:[endorsed,second],outstandingCount:0}),false);
  const retract=endorsementEvidenceCommand({...report,revision:4,sha256:sha(4)},endorsed,{retract:true,reason:'Wrong copy',sourceReference:'Corrected notice'},today);
  assert.equal(retract.endorsementSha256,receipt.sha256);assert.equal(retract.payeeId,first.payeeId);
  const undo={payeeId:retract.payeeId,endorsementSha256:retract.endorsementSha256,reason:retract.reason,sourceReference:retract.sourceReference,
    actor:'manager',createdAt:today,event:{id:id(14),revision:5,sha256:sha(5)}};
  assert.ok(validEndorsements({items:[{...first,endorsement:null,lastRetraction:undo},second],outstandingCount:2}));
});
