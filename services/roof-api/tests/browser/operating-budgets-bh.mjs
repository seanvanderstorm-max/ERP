import assert from 'node:assert/strict';
import {act,read,base,recordedScreen} from './operating-budgets-driver.mjs';
import {account,annual,intake} from './operating-budgets-intake.mjs';

export async function verify(harness){
  const {planner,head}=await intake(harness,[['define_account',account],['enter_annual_line',annual]]);
  const data={lineRef:annual.line,month:'2027-01',amountCents:'92525',reason:'Reduce January production for a documented winter closure.'};
  const event=await act(planner,'override_month',data);
  const original=head.result.line.monthlyCents;
  assert.deepEqual(event.result.line.monthlyCents,original.map((v,i)=>i===3?'92525':v));
  assert.equal(event.result.line.annualCents,'1192526');
  const detail=await read(planner,base+'/'+head.workbookId);
  assert.deepEqual(detail.history.find(e=>e.sha256===head.sha256).result.line.monthlyCents,original);
  await recordedScreen(planner,event);
  return 'changed only January to $925.25, verified the other eleven months and recomputed annual sales of $11,925.26, and reopened its source edition.';
}
