import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {validRecoverability,authenticRecoverability,validRecoverabilityHistory,reviewRecoverabilityCommand} from '../src/lib/depreciation-recoverability.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';

const pin=(revision=1)=>({id:randomUUID(),revision,sha256:'a'.repeat(64)});
const statement=(amount,revision)=>({...pin(revision),sourceReference:'Statement '+revision,statementDate:'2026-11-20',recoverableDepreciationCents:amount});
const claim={id:randomUUID(),jobId:randomUUID()},file={fileId:randomUUID(),recoverableMaximumCents:'15000',statement:statement('15000',1)};
async function comparison(maximum){
  const filings=[1,2].map(packetVersion=>{
    const filing=pin(),decision=pin(),match=pin();
    const excess=n=>maximum===null?null:String(Math.max(0,n-Number(maximum)));
    return {filingId:filing.id,filing,packetVersion,requestedCents:'12000',approvedCents:'11000',deniedCents:'0',outstandingCents:'1000',matchedCents:'6000',remainingApprovedCents:'5000',
      requestedOverCents:excess(12000),approvedOverCents:excess(11000),matchedOverCents:excess(6000),decisions:[{decision,approvedCents:'11000',deniedCents:'0'}],
      receiptMatches:[{match,decisionId:decision.id,amountCents:'6000',sourceStatus:'externally_recorded'}]};
  });
  const body={format:'roofus-recoverability-review-v1',fileId:file.fileId,claimId:claim.id,jobId:claim.jobId,originalStatement:file.statement,selectedStatement:statement(maximum,2),
    originalMaximumCents:'15000',selectedMaximumCents:maximum,changeCents:maximum===null?null:String(Number(maximum)-15000),filings,current:filings[1],distinctMatchedCents:'12000',
    distinctMatchedOverCents:maximum===null?null:String(Math.max(0,12000-Number(maximum))),financialEffect:'none'};
  return {...body,sha256:await handoffReportHash(body)};
}
test('shows actual separately allocated funds across editions without aggregating their overlapping requests and approvals',async()=>{
  const r=await comparison('10000');
  assert.equal(validRecoverability(r,file,claim),true);assert.equal(await authenticRecoverability(r),true);
  assert.equal(r.current.matchedOverCents,'0');assert.equal(r.distinctMatchedOverCents,'2000');
  assert.equal(validRecoverability({...r,distinctMatchedOverCents:'0'},file,claim),false);
  const corrupt=structuredClone(r);corrupt.filings[0].receiptMatches[0].match=corrupt.filings[1].receiptMatches[0].match;
  assert.equal(validRecoverability(corrupt,file,claim),false);
  const altered=structuredClone(r);altered.selectedStatement.sourceReference='Another source';assert.equal(await authenticRecoverability(altered),false);
});
test('abstains on an unstated maximum and computes excess against an explicit zero',async()=>{
  for(const max of [null,'0']){
    const r=await comparison(max);
    assert.equal(validRecoverability(r,file,claim),true);
    assert.equal(r.current.matchedOverCents,max===null?null:'6000');
    assert.equal(r.distinctMatchedOverCents,max===null?null:'12000');
  }
});
test('pins the actual source and comparison while retaining the original decision and exact review note',async()=>{
  const report=await comparison('10000'),state={file,revision:3,sha256:'b'.repeat(64)},view={report,canReview:true};
  const command=reviewRecoverabilityCommand(state,view,'  First line\r\nSecond line.  ');
  assert.equal(command.note,'First line\nSecond line.');assert.equal(command.reportSha256,report.sha256);assert.equal(command.statementSha256,report.selectedStatement.sha256);
  assert.throws(()=>reviewRecoverabilityCommand(state,{...view,canReview:false},'A note'));
  const e={...pin(4),fileId:file.fileId,claimId:claim.id,jobId:claim.jobId,action:'review_recoverability',actor:'Controller',createdAt:'2026-11-20T12:00:00Z'};
  e.data={reviewId:e.id,report,note:command.note};
  const entry={...e.data,event:{id:e.id,revision:e.revision,sha256:e.sha256},actor:e.actor,createdAt:e.createdAt};
  assert.equal(validRecoverabilityHistory({latest:entry,items:[entry]},file,claim,[e]),true);
  assert.equal(validRecoverabilityHistory({latest:entry,items:[{...entry,note:'Changed'}]},file,claim,[e]),false);
});
