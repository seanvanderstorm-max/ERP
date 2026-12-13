import test from 'node:test';
import assert from 'node:assert/strict';
import {receiptMatchCommand,validReceiptMatches,verifyReceiptMatchHistory} from '../src/lib/depreciation-receipt-matches.mjs';
const pin=n=>({id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),revision:n,sha256:n.toString(16).padStart(64,'0')});
const actor='Collections',createdAt='2026-11-21T16:00:00Z',filingId=pin(3).id;
const approvals={items:[4,5].map(n=>({decisionId:pin(n).id,event:pin(n),filingId,status:'recorded',approvedCents:'7500'}))};
const source={kind:'external',sourceId:pin(12).id,reviewSha256:pin(13).sha256},application={sourceSystem:'Sage 50',accountReference:'AG01',invoiceReference:'I002',
  invoiceDate:'2026-11-01',invoiceCents:'10000',receiptReference:'R05',receiptTrace:'ACH880',receiptDate:'2026-11-05',receiptCents:'17500',payerRole:'carrier',payerName:'Carrier desk',
  applicationReference:'AR482',applicationDate:'2026-11-07',appliedCents:'9000',sourceStatus:'externally_recorded',bankClearanceVerified:false};
const match=(n,target,amountCents)=>({...pin(n),action:'match_decision_receipt',actor,createdAt,data:{matchId:pin(n).id,decisionId:pin(target).id,decision:pin(target),filingId,source,application,amountCents,sourceReference:'Carrier advice'}});
const first=match(7,4,'6500'),second=match(8,5,'2500'),stamp=e=>({...e.data,actor,createdAt,event:pin(e.revision),status:'recorded',voided:null});
const by=(index,used)=>({decisionId:pin(index).id,decision:pin(index),filingId,approvedCents:'7500',matchedCents:used,remainingCents:String(7500n-BigInt(used))});
const state={items:[stamp(first),stamp(second)],byDecision:[by(4,'6500'),by(5,'2500')]};
test('two decisions may share a receipt line exactly once up to its retained application total',()=>{
  assert.ok(validReceiptMatches(state,approvals));assert.ok(verifyReceiptMatchHistory(state,approvals,[first,second]));
  assert.equal(validReceiptMatches({...state,items:[stamp(first),stamp(match(8,5,'2501'))],byDecision:[by(4,'6500'),by(5,'2501')]},approvals),false);
  assert.equal(validReceiptMatches({...state,items:[stamp(first),{...stamp(second),application:{...application,payerRole:'homeowner'}}]},approvals),false);
});
test('a void releases only its own sourced amount and retains the earlier match',()=>{
  const correction={reason:'Wrong approval',sourceReference:'Receipt correction',matchId:second.id,matchSha256:second.sha256};
  const entry={...pin(9),actor,createdAt,action:'void_decision_match',data:correction},row={...stamp(second),status:'voided',voided:{reason:correction.reason,sourceReference:correction.sourceReference,event:pin(9),actor,createdAt}};
  const corrected={items:[stamp(first),row],byDecision:[by(4,'6500'),by(5,'0')]};
  assert.ok(verifyReceiptMatchHistory(corrected,approvals,[first,second,entry]));
  assert.equal(verifyReceiptMatchHistory(corrected,approvals,[first,second,{...entry,data:{...correction,matchSha256:first.sha256}}]),false);
});
test('remaining approval and available application are both mandatory before matching',()=>{
  const report={canManageReceiptMatches:true,revision:7,sha256:first.sha256,receiptMatches:{items:[stamp(first)],byDecision:[by(4,'6500'),by(5,'0')]}};
  const candidate={...application,source,matchedCents:'6500',availableCents:'2500'};
  const form={action:'match_decision_receipt',source,decisionId:pin(5).id,decisionSha256:pin(5).sha256,amount:'25.00',sourceReference:'Second claim notice'};
  assert.equal(receiptMatchCommand(report,form,candidate).amountCents,'2500');
  assert.throws(()=>receiptMatchCommand(report,{...form,amount:'25.01'},candidate),/both the remaining carrier approval/);
  assert.throws(()=>receiptMatchCommand(report,{...form,decisionId:pin(4).id,decisionSha256:pin(4).sha256},candidate));
});
