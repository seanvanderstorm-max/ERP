import assert from 'node:assert/strict';
import {act,base,openStatement,read} from './management-statements-driver.mjs';

export async function verify({login}){
  const preparer=await login('preparer'),title='Fort Worth monthly management statement';
  await preparer.page.setViewportSize({width:390,height:844});
  const event=await act(preparer,'open_management_month',{title,month:'2024-02',reason:'Prepare the February management statement from a fresh company close.'});
  assert.equal(event.revision,1);assert.equal(event.data.month,'2024-02');
  const detail=await read(preparer,base+'/'+event.workbookId);
  assert.equal(detail.workbook.title,title);assert.equal(detail.workbook.currency,'USD');
  assert.equal(detail.workbook.periodStart,'2024-02-01');assert.equal(detail.workbook.periodEnd,'2024-02-29');
  assert.equal(detail.history.length,1);assert.equal(detail.history[0].sha256,event.sha256);
  await preparer.page.reload();
  const menu=preparer.page.getByRole('button',{name:'Open navigation',exact:true});
  if(await menu.isVisible())await menu.click();
  await preparer.page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Management statements',exact:true}).click();
  await openStatement(preparer,event.workbookId);await preparer.page.getByRole('heading',{name:title,exact:true}).waitFor();
  const limited=await login('single-branch-reader',{branchIds:[preparer.ctx.branchIds[0]],open:false});
  const rejected=await read(limited,base+'/'+event.workbookId,403);assert.ok(!JSON.stringify(rejected).includes(title));
  return 'created a US-dollar monthly management statement, reopened its original February edition at phone width and confirmed a single-branch operator could not read the company workbook.';
}
