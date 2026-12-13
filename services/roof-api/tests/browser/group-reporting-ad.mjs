import assert from 'node:assert/strict';
import {act,base,get,openedEdition,period} from './group-reporting-driver.mjs';
import {calendar,onFirst} from './group-reporting-factory.mjs';
export async function verify(harness){
  return onFirst(harness,'C','group',async({state,team})=>{
    const saved=await act(team,'set_reporting_calendar',calendar);
    assert.equal(saved.data.basis,'accrual');
    const book=(await get(team,base+'/'+state.group.workbookId)).workbook;
    assert.equal(book.periodStart,period.periodStart);assert.equal(book.periodEnd,period.periodEnd);
    await openedEdition(team,saved);
    return 'saved a March accrual reporting calendar and reopened its dated workbook, preserving March 1 through March 31 for comparison with separately accepted source balances.';
  });
}
