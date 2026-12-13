import assert from 'node:assert/strict';
import {createMortgageCase,readMortgageCase} from './mortgage-case-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyMortgageCustody(page,fixture){
  const s=await createMortgageCase(page,fixture),day=fixture.claim.data.lossDate;
  const custody=s.area.getByRole('region',{name:'Physical check custody',exact:true});
  async function record(from,to,time,offset,reference){
    const released=custody.getByLabel('Released by',{exact:true});
    if(await released.inputValue()!==from)await released.fill(from);
    await custody.getByLabel('Received by',{exact:true}).fill(to);
    await custody.getByLabel('Custody handoff time',{exact:true}).fill(day+'T'+time);
    await custody.getByLabel('Handoff UTC offset',{exact:true}).fill(offset);
    await custody.getByLabel('Custody source reference',{exact:true}).fill(reference);
    const {event}=await savedCommand(page,s.base,()=>button(custody,'Record custody handoff').click());
    assert.equal(event.data.handoffId,event.id);assert.equal(event.data.transferredAt,day+'T'+time+offset);
    assert.equal(Date.parse(event.data.transferredAtUtc),Date.parse(day+'T'+time+offset));
    await custody.getByText('Current custodian · '+to,{exact:true}).waitFor();
    return event;
  }
  const branch='Texas office courier desk',lockbox='Regional lender lockbox';
  const first=await record('Front desk clerk',branch,'09:30:15','-06:00','Custody slip S-43');
  assert.equal(first.data.previousHandoff,null);
  const second=await record(branch,lockbox,'17:10:05','Z','Lender handoff S-44');
  assert.equal(second.data.previousHandoff.sha256,first.sha256);
  const old=custody.getByRole('article',{name:'Custody handoff Custody slip S-43',exact:true});
  const last=custody.getByRole('article',{name:'Custody handoff Lender handoff S-44',exact:true});
  assert.equal(await button(old,'Void custody handoff').count(),0);
  await button(last,'Void custody handoff').click();
  const reason='The lockbox confirmed the package never changed hands.';
  await last.getByLabel('Custody void reason',{exact:true}).fill(reason);
  await last.getByLabel('Custody void source reference',{exact:true}).fill('Lockbox correction LC-44');
  await savedCommand(page,s.base,()=>button(last,'Save custody void').click());
  await custody.getByText('Current custodian · '+branch,{exact:true}).waitFor();
  await button(s.checks,'Back to check register').click();await button(s.checks,'Browse mortgage cases').click();
  await button(s.checks,'Open mortgage case '+s.reference).click();
  const {report}=await readMortgageCase(page,s.checks,s.base);
  assert.equal(report.custody.currentCustodian,branch);assert.equal(report.custody.latestHandoff.sha256,first.sha256);
  assert.equal(report.custody.items.length,2);assert.equal(report.case.heldCheck.holder,s.case.heldCheck.holder);
  assert.equal(report.currentCheck.remainingCents,'150001');assert.equal(report.currentCheck.sha256,s.current.sha256);
  await last.getByText(reason,{exact:false}).waitFor();assert.equal(await button(last,'Void custody handoff').count(),0);
  console.log('P7IM signed-in Chromium recorded two physical handoffs using explicit offsets, preserved their exact order and UTC instants, and voided the last observation to restore the previous custodian while leaving the legal check holder and $1500.01 balance unchanged.');
}
