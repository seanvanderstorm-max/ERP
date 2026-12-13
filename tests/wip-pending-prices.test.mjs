import test from 'node:test';
import assert from 'node:assert/strict';
import {authenticPending,closePending,pendingCommand,pendingDraft,pendingPage,pendingPath,validPendingComparison,verifyPendingClaimProof} from '../src/lib/wip-pending-prices.mjs';
import {handoffReportHash} from '../src/lib/retained-report-hash.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),job={id:id(1),customerId:id(2),branchId:id(3)},today='2026-10-20',h='a'.repeat(64);
const draft={...pendingDraft(null),kind:'disputed_change',reference:'CO-4',sourceParty:'Property owner',observedDate:today,evidence:{kind:'external_reference',reference:'10/20 letter',sha256:h},description:'Awaiting waterproofing definition.'};
const cmd=pendingCommand(null,draft,today),{action,expectedRevision,expectedSha256,...data}=cmd;
const body={id:id(5),jobId:job.id,branchId:job.branchId,customerId:job.customerId,changeId:id(5),action,status:'open',previousSha256:null,revision:1,actor:'finance',createdAt:today+'T19:00:00Z',financialEffect:'none',data,resolution:null};
test('retained pending source distinguishes an unstated amount, explicit zero and deduction',async()=>{
  assert.equal(cmd.amountCents,null);assert.equal(pendingCommand(null,{...draft,amount:'0.00'},today).amountCents,'0');assert.equal(pendingCommand(null,{...draft,amount:'-12.34'},today).amountCents,'-1234');
  const e={...body,sha256:await handoffReportHash(body)};assert.ok(await authenticPending(e,job));assert.ok(await pendingPage({scope:'restricted',canRecord:true,items:[e],nextAfterId:null,financialEffect:'none'},job,null));
  assert.equal(await authenticPending({...e,data:{...e.data,amountCents:'0'}},job),false);
  const closure=closePending(e,{disposition:'withdrawn',resolvedDate:today,reason:'Customer withdrew their request.',evidence:draft.evidence},today);
  assert.equal(closure.expectedSha256,e.sha256);assert.throws(()=>closePending(e,{...closure,resolvedDate:'2026-01-01'},today));
});
test('pending records do not enter the saved approved price, including records sharing an economic basis',async()=>{
  const accepted={id:id(6),revision:1,sha256:h,openingCents:'10000000',changeTotalCents:'1000',closingCents:'10001000',apiPath:'/v1/jobs/'+job.id+'/wip-workpaper/price-bridges/'+today+'/revisions/1'};
  const item={id:id(5),changeId:id(5),jobId:job.id,customerId:job.customerId,sourceKind:'disputed_change',reference:'CO-4',status:'open',asOfDate:today,amountCents:'420000',sha256:h,revision:1,apiPath:pendingPath(job)+'/'+id(5)+'/revisions/1'};
  const report={jobId:job.id,cutoff:today,accepted,items:[item],financialEffect:'none',jobScope:'available',claimScope:'restricted'};
  assert.ok(validPendingComparison(report,job,today));assert.equal(validPendingComparison({...report,accepted:{...accepted,closingCents:'10421000'}},job,today),false);
  assert.equal(validPendingComparison({...report,items:[{...item,apiPath:'/other'}]},job,today),false);
  const src={id:id(9),sourceKind:'pending_supplement',customerId:job.customerId,economicKey:'supplement/'+id(9),reference:'Field change',asOfDate:today,revision:1,decisionRevision:0},ev={title:'Field change',description:'Roof drain relocation',versionSha256:h};
  const s={...src,sha256:await handoffReportHash({data:src,evidence:ev}),apiPath:'/exact'};assert.ok(await verifyPendingClaimProof(s,{source:s,evidence:ev}));
  assert.equal(await verifyPendingClaimProof(s,{source:s,evidence:{...ev,title:'Different worksheet'}}),false);
});
