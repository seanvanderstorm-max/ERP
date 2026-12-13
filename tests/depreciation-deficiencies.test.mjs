import test from 'node:test';
import assert from 'node:assert/strict';
import {deficiencyCommand,validDeficiencies,verifyDeficiencyHistory} from '../src/lib/depreciation-deficiencies.mjs';
const pin=n=>({id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),revision:n,sha256:n.toString(16).padStart(64,'0')});
const actor='Controller',createdAt='2026-11-21T15:00:00Z',evidence={kind:'external_reference',reference:'Adjuster letter',sha256:null};
const filing={filingId:pin(8).id,event:pin(8),status:'recorded',packetVersion:1,filedDate:'2026-11-18'},filings={items:[filing]};
const event=(n,itemName,amountCents)=>({...pin(n),action:'record_deficiency',actor,createdAt,data:{deficiencyId:pin(n).id,filingId:filing.filingId,filing:filing.event,
  packetVersion:1,itemName,requestText:'Please document\ncompleted work.',carrierReference:'Carrier letter 27',noticeDate:'2026-11-20',dueDate:'2026-11-16',amountCents,evidence}});
const proof=event(9,'Photo',null),invoice=event(10,'Invoice','0'),view=e=>({...e.data,actor,createdAt,event:pin(e.revision),status:'open',closure:null});
const list={items:[view(proof),view(invoice)],openCount:2,withdrawnCount:0,voidedCount:0};
test('separate items on one notice retain their zero/unknown amounts and actually quoted due date',()=>{
  assert.ok(validDeficiencies(list,filings));assert.ok(verifyDeficiencyHistory(list,filings,[proof,invoice]));
  assert.equal(verifyDeficiencyHistory({...list,items:[{...view(proof),amountCents:'0'},view(invoice)]},filings,[proof,invoice]),false);
  assert.equal(validDeficiencies(list,{items:[{...filing,status:'voided'}]}),false);
});
test('withdrawal preserves each original request while its sibling remains open',()=>{
  const entry={...pin(11),actor,createdAt,action:'withdraw_deficiency',data:{deficiencyId:proof.id,deficiencySha256:proof.sha256,reason:'No longer needed',withdrawnDate:'2026-11-21',evidence}};
  const closure={action:entry.action,reason:entry.data.reason,withdrawnDate:entry.data.withdrawnDate,evidence,actor,createdAt,event:pin(11)};
  const amended={...list,openCount:1,withdrawnCount:1,items:[{...view(proof),status:'withdrawn',closure},view(invoice)]};
  assert.ok(verifyDeficiencyHistory(amended,filings,[proof,invoice,entry]));
  assert.equal(verifyDeficiencyHistory(amended,filings,[proof,invoice,{...entry,data:{...entry.data,deficiencyId:invoice.id}}]),false);
});
test('new notices pin a recorded receipt and distinguish an explicitly stated zero',()=>{
  const r={file:{},revision:10,sha256:invoice.sha256,filings,deficiencies:list,canManageDeficiencies:true};
  const form={...proof.data,action:'record_deficiency',filingSha256:filing.event.sha256,amount:'0.00'};
  assert.equal(deficiencyCommand(r,form,'2026-11-21').amountCents,'0');
  assert.equal(deficiencyCommand(r,{...form,amount:'',dueDate:''},'2026-11-21').amountCents,null);
  assert.throws(()=>deficiencyCommand(r,{...form,noticeDate:'2026-11-17'},'2026-11-21'));
  assert.throws(()=>deficiencyCommand(r,{...form,filingSha256:invoice.sha256},'2026-11-21'));
});
