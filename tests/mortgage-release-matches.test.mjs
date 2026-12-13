import test from 'node:test';
import assert from 'node:assert/strict';
import {drawMatchCommand,validMatchBalances,validReleaseCandidates,verifyMatchSources} from '../src/lib/mortgage-release-matches.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),sha=n=>String(n).repeat(64),pin=e=>({id:e.id,revision:e.revision,sha256:e.sha256}),caseId=id(9);
const release={id:id(31),checkId:caseId,revision:2,sha256:sha(7),releaseReference:'R-1',sourceReference:'Bank log',releaseDate:'2026-11-18',amountCents:'10000'};
const term=n=>({id:id(n),revision:n,sha256:sha(n),action:'record_draw_terms',data:{drawId:id(n),maximumCents:'9000'}});
const t1=term(2),t2=term(3);
const draw=e=>({drawId:e.id,drawReference:'Draw '+e.revision,terms:pin(e),revisions:[{event:pin(e)}],maximumCents:'9000',matchedCents:'0',remainingCents:'9000'});
const a=draw(t1),b=draw(t2),audit={actor:'collector',createdAt:'2026-11-20T19:00:00Z'};
const match=(e,n,amount,kind)=>({...audit,id:id(n),caseId,revision:n,sha256:sha(n),action:'match_draw_release',data:{matchId:id(n),drawId:e.id,
  drawReference:'Draw '+e.revision,terms:pin(e),release,amountCents:amount,kind,sourceReference:'Release notice '+n}});
const first=match(t1,4,'6000','partial'),last=match(t2,5,'4000','final');
const row=e=>({...e.data,...audit,status:'recorded',match:pin(e),voided:null}),matched={count:2,items:[row(first),row(last)]};
const draws={items:[{...a,matchedCents:'6000',remainingCents:'3000',availableToMatchCents:'3000',finalMatch:null},
  {...b,matchedCents:'4000',remainingCents:'5000',availableToMatchCents:'0',finalMatch:pin(last)}]};
const report={case:{},caseId,revision:4,sha256:first.sha256,canManageDrawMatches:true,drawMatches:{count:1,items:[row(first)]}};
const candidate={release,matchedCents:'6000',remainingCents:'4000'},form={releaseSha256:release.sha256,amount:'40.00',kind:'final',sourceReference:'Lender reply'};
test('scoped release pages and commands enforce both remaining balances and one active allocation per draw/release pair',()=>{
  assert.ok(validReleaseCandidates({items:[candidate],nextBeforeRevision:null},caseId,25));
  assert.equal(validReleaseCandidates({items:[{...candidate,remainingCents:'4001'}],nextBeforeRevision:null},caseId,25),false);
  assert.equal(validReleaseCandidates({items:[candidate],nextBeforeRevision:2},caseId,25,2),false);
  assert.equal(validReleaseCandidates({items:[candidate],nextBeforeRevision:null},id(11),25),false);
  assert.equal(drawMatchCommand(report,b,form,[candidate]).amountCents,'4000');
  assert.throws(()=>drawMatchCommand(report,b,{...form,amount:'40.01'},[candidate]));
  assert.throws(()=>drawMatchCommand(report,a,form,[candidate]),/already/);
});
test('the same release can be divided across draws once up to its face, with unused authorization distinguishable after a final match',()=>{
  assert.ok(validMatchBalances(matched,draws,caseId));assert.ok(verifyMatchSources(matched,draws,[t1,t2,first,last],caseId));
  assert.equal(validMatchBalances({...matched,items:[row(first),{...row(last),amountCents:'4001'}]},draws,caseId),false);
  assert.equal(validMatchBalances(matched,{items:[draws.items[0],{...draws.items[1],availableToMatchCents:'5000'}]},caseId),false);
  const undo={...audit,id:id(6),caseId,revision:6,sha256:sha(6),action:'void_draw_match',data:{matchId:last.id,matchSha256:last.sha256,reason:'Wrong draw',sourceReference:'Correction'}};
  const reverted={...row(last),status:'voided',voided:{...audit,event:pin(undo),reason:undo.data.reason,sourceReference:undo.data.sourceReference}};
  assert.ok(verifyMatchSources({count:2,items:[row(first),reverted]},{items:[draws.items[0],{...b,finalMatch:null,availableToMatchCents:'9000'}]},[t1,t2,first,last,undo],caseId));
});
