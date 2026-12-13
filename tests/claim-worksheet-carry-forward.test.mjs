import {test} from 'node:test';
import assert from 'node:assert/strict';
import {carriedDecisionRequest,toggleCarriedDecision,validCarryReport,worksheetDraft} from '../src/lib/variance-worksheet.mjs';

const a='a'.repeat(64),b='b'.repeat(64),h='c'.repeat(64),worksheet={revision:2,latest:{sha256:h}};
const side={code:'RIDGE',description:'Ridge cap',amountCents:'3300',sourceLocator:'Sheet 1'};
const comparison={carrier:{sha256:a},contractor:{sha256:b},lines:[
  {code:'RIDGE',carrier:side,contractor:null,status:'carrier_only',differenceCents:'-3300'}]};
const prior={code:'RIDGE',disposition:'needs_clarification',note:'Verify ridge height.'};
const report={approved:{id:'approved',revision:2,sha256:h},carrierSha256:a,contractorSha256:b,eligible:[prior],unavailable:[]};

test('revised sources and prior approvals start blank until an eligible line is selected',()=>{
  const original=worksheetDraft(comparison,worksheet);
  Object.assign(original.lines[0],prior);
  assert.equal(worksheetDraft({...comparison,carrier:{sha256:h}},worksheet,original).lines[0].note,'');
  assert.equal(worksheetDraft(comparison,worksheet,{...original,status:'approved'}).lines[0].note,'');
  const relocated={...comparison,lines:[{...comparison.lines[0],carrier:{...side,sourceLocator:'Sheet 9'}}]};
  assert.equal(worksheetDraft(relocated,worksheet,original).lines[0].note,'');
});
test('pins only selected approved wording and restores the manual draft when deselected',()=>{
  let draft={...worksheetDraft(comparison,worksheet),carryOptions:report};
  draft.lines[0].note='Local draft';
  assert.ok(validCarryReport(report,draft));
  assert.deepEqual(carriedDecisionRequest(draft),{});
  draft=toggleCarriedDecision(draft,'RIDGE',true);
  assert.equal(draft.lines[0].note,prior.note);
  assert.deepEqual(carriedDecisionRequest(draft),{carryForward:{worksheetRevision:2,worksheetSha256:h,codes:['RIDGE']}});
  assert.equal(worksheetDraft(comparison,worksheet,draft).lines[0].note,'Local draft');
  assert.throws(()=>carriedDecisionRequest({...draft,lines:[{...draft.lines[0],note:'Altered wording'}]}));
  assert.equal(validCarryReport({...report,carrierSha256:h},draft),false);
  assert.equal(validCarryReport({...report,unavailable:[{code:'RIDGE',reason:'source_changed'}]},draft),false);
  const manual=toggleCarriedDecision(draft,'RIDGE',false);
  assert.equal(manual.lines[0].note,'Local draft');assert.deepEqual(carriedDecisionRequest(manual),{});
});
