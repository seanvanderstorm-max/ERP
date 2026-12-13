import assert from 'node:assert/strict';
import {act,base,openComparison,read} from './comparative-statements-driver.mjs';
import {verify as verifyContracts} from './verify-contract-sections.mjs';
import {checkPurchaseOrderNumbers} from './check-purchase-order-numbers.mjs';
import {verifyCashHub} from './verify-cash-hub.mjs';

export async function verify(harness){
  const {login}=harness;
  const planner=await login('preparer');
  await planner.page.setViewportSize({width:390,height:844});
  const title='North Texas comparative statements';
  const event=await act(planner,'create_comparison',{title,currentMonth:'2026-01',reason:'Compare January with the previous December after the calendar rollover.'});
  assert.equal(event.revision,1);
  const detail=await read(planner,base+'/'+event.workbookId);
  assert.equal(detail.history[0].sha256,event.sha256);
  assert.equal(detail.workbook.title,title);
  assert.deepEqual(detail.workbook.periods,{current:'2026-01',prior:'2025-12'});
  await planner.page.reload();
  const menu=planner.page.getByRole('button',{name:'Open navigation',exact:true});
  if(await menu.isVisible())await menu.click();
  await planner.page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Comparative statements',exact:true}).click();
  await openComparison(planner,event.workbookId);
  await planner.page.getByRole('heading',{name:title,exact:true}).waitFor();
  const limited=await login('branch-only',{branchIds:[planner.ctx.branchIds[0]],open:false});
  const denied=await read(limited,base+'/'+event.workbookId,403);
  assert.ok(!JSON.stringify(denied).includes(title));
  await checkPurchaseOrderNumbers(harness);
  await verifyContracts(harness);
  await verifyCashHub(harness);
  return 'reopened the January 2026 comparison against December 2025 on a phone-width screen, verified branch restrictions, used the assigned PO number across purchasing, checked the contract and change-order tabs and retained an entered payment while switching between cash and job costs.';
}
