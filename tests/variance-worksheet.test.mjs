import test from 'node:test';
import assert from 'node:assert/strict';
import {validWorksheetEvent,worksheetDraft} from '../src/lib/variance-worksheet.mjs';

const source={sourceReference:'estimate',revision:1,sha256:'a'.repeat(64)},claim={id:'claim',jobId:'job',branchId:'branch'};
const item=(code,amountCents)=>({code,description:code,amountCents});
const lines=[
  {code:'A',carrier:item('A','100'),contractor:item('A','100'),differenceCents:'0',status:'matched'},
  {code:'B',carrier:null,contractor:item('B','0'),differenceCents:'0',status:'contractor_only'},
  {code:'C',carrier:item('C','2'),contractor:null,differenceCents:'-2',status:'carrier_only'}];
const comparison={carrier:source,contractor:source,lines},worksheet={revision:0,latest:null};
test('worksheet keeps coverage-only differences even for $0 and excludes matched equal lines',()=>{
  const draft=worksheetDraft(comparison,worksheet);assert.deepEqual(draft.lines.map(l=>l.code),['B','C']);
  const prepared={claimId:claim.id,jobId:claim.jobId,branchId:claim.branchId,status:'prepared',actor:'p',preparedBy:'p',
    sha256:source.sha256,revision:1,previousSha256:null,carrier:source,contractor:source,differenceCents:'-2',
    carrierSubtotalCents:'102',contractorSubtotalCents:'100',lines:draft.lines.map(l=>({...l,disposition:'accept_difference',note:'Verified'}))};
  assert.equal(validWorksheetEvent(prepared,claim),true);
  assert.equal(validWorksheetEvent({...prepared,status:'approved'},claim),false);
  assert.equal(validWorksheetEvent({...prepared,status:'approved',actor:'reviewer'},claim),true);
});
test('after a refreshed source, unchanged decisions are retained and changed line decisions need a new review',()=>{
  const old=worksheetDraft(comparison,worksheet);
  old.lines.forEach(l=>Object.assign(l,{note:'Checked the estimate',disposition:'needs_clarification'}));
  const next=worksheetDraft({...comparison,lines:lines.map(l=>l.code==='C'?{...l,carrier:item('C','3'),differenceCents:'-3'}:l)},worksheet,old);
  assert.equal(next.lines[0].note,'Checked the estimate');assert.equal(next.lines[1].note,'');assert.equal(next.lines[1].disposition,'');
});
