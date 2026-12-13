import test from 'node:test';
import assert from 'node:assert/strict';
import {drawTermsCommand,validDrawState,verifyDrawSources} from '../src/lib/mortgage-draws.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),sha=n=>String(n).repeat(64),pin=e=>({id:e.id,revision:e.revision,sha256:e.sha256});
const report={case:{heldCheck:{holder:'Original holder',checkDate:'2026-11-18'}},canManageDraws:true,revision:1,sha256:sha(1),draws:{count:0,items:[]},
  currentCheck:{remainingCents:'10000'},documentChecklist:{asOfDate:'2026-11-21'}};
const form={drawReference:'Draw A',lenderName:'Mortgage lender',conditions:'Inspection approval\nProof of materials',maximum:'2500.01',termsDate:'2026-11-10',sourceReference:'Lender contract'};
const common={actor:'collector',createdAt:'2026-11-20T18:00:00Z'},terms={lenderName:form.lenderName,conditions:form.conditions,maximumCents:'250001',termsDate:form.termsDate,sourceReference:form.sourceReference};
const first={...common,id:id(2),revision:2,sha256:sha(2),action:'record_draw_terms',data:{...terms,drawId:id(2),drawReference:'Draw A'}};
const history=(e,t,reason=null)=>({...t,...common,event:pin(e),reason});
const draw={drawId:first.id,drawReference:'Draw A',...terms,terms:pin(first),originalTerms:pin(first),matchedCents:'0',remainingCents:'250001',overMatchedCents:'0',revisions:[history(first,terms)]};
test('source-reported terms retain a named lender, multiline conditions, explicit zero and independent check balance',()=>{
  const cmd=drawTermsCommand(report,form);
  assert.equal(cmd.lenderName,'Mortgage lender');assert.equal(cmd.maximumCents,'250001');assert.equal(cmd.conditions,form.conditions);
  assert.equal(cmd.termsDate,'2026-11-10');
  assert.equal(drawTermsCommand(report,{...form,maximum:'0',termsDate:''}).maximumCents,'0');
  for(const changed of [{maximum:''},{maximum:'-0.01'},{lenderName:''},{termsDate:'2026-11-22'},{conditions:'A\tB'}])assert.throws(()=>drawTermsCommand(report,{...form,...changed}));
});
test('retained draw edition and remaining cap agree with the exact written revisions and observed release sources',()=>{
  const rev={...common,id:id(3),revision:3,sha256:sha(3),action:'revise_draw_terms',data:{...terms,maximumCents:'0',drawId:first.id,termsSha256:first.sha256,reason:'Lender hold'}};
  const current={...draw,maximumCents:'0',remainingCents:'0',terms:pin(rev),revisions:[...draw.revisions,history(rev,{...terms,maximumCents:'0'},rev.data.reason)]};
  const state={count:1,items:[current]};
  assert.ok(validDrawState(state));assert.ok(verifyDrawSources(state,[first,rev]));
  assert.equal(verifyDrawSources(state,[first,{...rev,data:{...rev.data,termsSha256:sha(9)}}]),false);
  assert.equal(validDrawState({count:1,items:[{...current,remainingCents:'1'}]}),false);
  assert.equal(verifyDrawSources({count:1,items:[{...current,matchedCents:'3',overMatchedCents:'3'}]},[first,rev]),false);
  assert.throws(()=>drawTermsCommand({...report,draws:state},{...form,drawId:first.id,termsSha256:first.sha256,reason:'Correction'}),/latest terms/);
});
