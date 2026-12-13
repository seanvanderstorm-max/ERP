import assert from 'node:assert/strict';
import test from 'node:test';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
import {openDepreciationFile,validDepreciationHandoff,validDepreciationHistory,validDepreciationReport,validStatementPage,verifyPinnedStatement} from '../src/lib/depreciation-file.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),hash=n=>n.toString(16).padStart(64,'0');
const claim={id:id(1),jobId:id(2),branchId:id(3)},scope={claimId:claim.id,jobId:claim.jobId,branchId:claim.branchId};
const source=(revision,maximum)=>({id:id(50+revision),revision,sha256:hash(revision),statementDate:'2026-05-01',sourceReference:'Statement '+revision,recoverableDepreciationCents:maximum});
const original=source(1,'0'),newer=source(2,null),openedAt='2026-06-02T05:00:00.000Z';
const file={...scope,fileId:id(9),statement:original,recoverableMaximumCents:'0',openedBy:'Collector',openedAt};
const event={...scope,id:file.fileId,fileId:file.fileId,action:'open',revision:1,previousSha256:null,sha256:hash(30),
  actor:file.openedBy,createdAt:openedAt,data:{statement:original,recoverableMaximumCents:'0'},financialEffect:'none'};
test('an old statement with an explicit zero maximum remains selectable when the latest omits it',()=>{
  const unopened={file:null,canOpen:true,revision:0,sha256:null,latestStatement:newer,financialEffect:'none'};
  assert.ok(validDepreciationReport(unopened,claim));assert.equal(openDepreciationFile(unopened,original).statementSha256,original.sha256);
  assert.throws(()=>openDepreciationFile(unopened,newer));
  const current={...unopened,canOpen:false,file,revision:1,sha256:event.sha256};
  assert.ok(validDepreciationReport(current,claim));assert.throws(()=>openDepreciationFile(current,original));
  assert.equal(validDepreciationReport({...current,file:{...file,recoverableMaximumCents:'1'}},claim),false);
});
test('source history supports older pages, rejects repeated and de-ordered revisions',()=>{
  const first=Array.from({length:25},(_,i)=>source(27-i,'2000'));
  assert.ok(validStatementPage({items:first,nextBeforeRevision:3},null));
  assert.ok(validStatementPage({items:[newer,original],nextBeforeRevision:null},3));
  assert.equal(validStatementPage({items:[source(3,'2000'),newer],nextBeforeRevision:null},3),false);
  assert.equal(validStatementPage({items:first,nextBeforeRevision:10},null),false);
});
test('file handoff and history agree with the exact opening and its branch',()=>{
  assert.ok(validDepreciationHandoff({file,events:[event]},claim));
  assert.ok(validDepreciationHistory({items:[event],nextBeforeRevision:null},claim,file.fileId,2,event.sha256));
  assert.equal(validDepreciationHandoff({file,events:[{...event,actor:'Other person'}]},claim),false);
  assert.equal(validDepreciationHandoff({file,events:[{...event,branchId:id(5)}]},claim),false);
});
test('opening a pinned statement authenticates every amount, including unrelated statement fields',async()=>{
  const data={...original,...scope,sourceKind:'carrier_statement',rcvCents:'10000',statedAcvCents:'10000',nonrecoverableDepreciationCents:'0',deductibleCents:null,
    statedPriorPaymentsCents:null,arithmeticCheck:{status:'matches',differenceCents:'0'}};delete data.sha256;
  const sha256=await handoffReportHash(data),saved={...file,statement:{...original,sha256}};
  const r={fileId:file.fileId,statement:{...data,sha256},currentStatementRevision:3,financialEffect:'none'};
  assert.equal(await verifyPinnedStatement(r,saved,claim),true);
  assert.equal(await verifyPinnedStatement({...r,statement:{...r.statement,deductibleCents:'1200'}},saved,claim),false);
  assert.equal(await verifyPinnedStatement({...r,statement:{...r.statement,claimId:id(8)}},saved,claim),false);
});
