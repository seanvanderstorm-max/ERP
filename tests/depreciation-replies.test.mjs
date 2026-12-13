import assert from 'node:assert/strict';
import test from 'node:test';
import {applyRetainedReply,replyCommand,validReplyState} from '../src/lib/depreciation-replies.mjs';
const pin=n=>({id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),revision:n,sha256:n.toString(16).padStart(64,'0')});
const actor='Collector',createdAt='2026-11-21T16:00:00Z',evidence={kind:'external_reference',reference:'Corrected invoice',sha256:null};
const initial=()=>({deficiencyId:pin(6).id,event:pin(6),filing:pin(5),noticeDate:'2026-11-18',closure:null,status:'open'});
const sent=(n,date)=>({...pin(n),actor,createdAt,action:'record_deficiency_reply',data:{replyId:pin(n).id,deficiencyId:pin(6).id,deficiency:pin(6),filingId:pin(5).id,filing:pin(5),
  replyDate:date,replyText:'Attached corrected proof.',recipientName:null,deliveryReference:'Portal '+n,evidence}});
test('a reply waits for carrier confirmation and does not resolve an existing or sibling request',()=>{
  const row=initial(),sibling={...initial(),deficiencyId:pin(10).id,event:pin(10)};
  const first=sent(7,'2026-11-19');
  assert.ok(applyRetainedReply(row,first));assert.ok(validReplyState(row));assert.equal(row.status,'awaiting_carrier');
  assert.equal(applyRetainedReply(sibling,first),false);assert.equal(sibling.status,'open');
  const resolve={...pin(9),actor,createdAt,action:'resolve_deficiency',data:{deficiencyId:row.deficiencyId,reply:pin(7),confirmationDate:'2026-11-21',reason:'Carrier acknowledged',evidence}};
  assert.ok(applyRetainedReply(row,resolve));assert.ok(validReplyState(row));assert.equal(row.status,'resolved');
  assert.equal(applyRetainedReply(row,sent(10,'2026-11-21')),false);
});
test('voiding a wrong later reply restores the earlier item and its exact delivery evidence',()=>{
  const row=initial();applyRetainedReply(row,sent(7,'2026-11-19'));applyRetainedReply(row,sent(8,'2026-11-20'));
  const v={...pin(9),actor,createdAt,action:'void_deficiency_reply',data:{deficiencyId:row.deficiencyId,replySha256:pin(8).sha256,reason:'Wrong recipient',sourceReference:'Notice'}};
  assert.equal(applyRetainedReply(row,{...v,data:{...v.data,replySha256:pin(7).sha256}}),false);
  assert.ok(applyRetainedReply(row,v));assert.ok(validReplyState(row));assert.equal(row.activeReply.event.sha256,pin(7).sha256);
  assert.ok(validReplyState({...row,status:'withdrawn'}));
});
test('an observed reply pins the filing and notice, using actual sending date and evidence',()=>{
  const row=initial(),r={canManageDeficiencies:true,revision:6,sha256:row.event.sha256};
  const form={action:'record_deficiency_reply',deficiencySha256:row.event.sha256,replyText:'Included new evidence',replyDate:'2026-11-20',recipientName:'',deliveryReference:'Portal',evidence};
  const cmd=replyCommand(r,row,form,'2026-11-21');assert.equal(cmd.filingSha256,row.filing.sha256);assert.equal(cmd.recipientName,null);
  assert.throws(()=>replyCommand(r,row,{...form,replyDate:'2026-11-17'},'2026-11-21'));
  assert.throws(()=>replyCommand(r,{...row,status:'resolved'},form,'2026-11-21'));
});
