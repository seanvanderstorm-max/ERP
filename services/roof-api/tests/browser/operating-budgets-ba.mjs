import assert from 'node:assert/strict';
import {act,base,opening,read} from './operating-budgets-driver.mjs';

export async function verify({login}){
  const planner=await login('planner');
  const created=await act(planner,'create_budget',opening);
  const {workbook,history}=await read(planner,base+'/'+created.workbookId);
  assert.equal(created.revision,1);
  assert.equal(history[0].sha256,created.sha256);
  assert.equal(workbook.startMonth,'2026-10');
  assert.equal(workbook.currency,'USD');
  assert.equal(workbook.months.length,12);
  assert.equal(workbook.months.at(-1),'2027-09');
  await planner.page.reload();
  await planner.page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Operating budgets',exact:true}).click();
  await planner.page.getByRole('combobox',{name:'Budget workbooks',exact:true}).selectOption(created.workbookId);
  await planner.page.getByRole('heading',{name:opening.title,exact:true}).waitFor();
  const partial=await login('branch-only',{branchIds:[planner.ctx.branchIds[0]],open:false});
  assert.ok(!JSON.stringify(await read(partial,base+'/'+created.workbookId,403)).includes(opening.title));
  return 'created and reopened an empty company USD operating budget covering October through the following September, and confirmed a reader limited to one branch could not retrieve it.';
}
