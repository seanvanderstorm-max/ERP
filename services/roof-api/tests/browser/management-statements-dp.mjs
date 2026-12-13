import assert from 'node:assert/strict';
import {seedManagement} from '../../dist/tests/helpers/fixture-management-path.js';
import {createBudgetActualSeal} from '../../dist/tests/helpers/fixture-budget-seal.js';
import {exercise} from './management-statements-team.mjs';
import {post} from './management-statements-driver.mjs';

export async function verify(harness){
  return exercise(harness,seedManagement,async({session,f,event,result,data,detail})=>{
    const close=result.set.close;
    assert.equal(close.seal.sha256,data.seal.sha256);assert.equal(close.netIncomeCents,'16000');
    assert.deepEqual(close.rows,detail.workbook.accounts);
    await post(session,event.action,data,event,409);
    const opening=await post(session,'open_management_month',{title:'Certified new-company month',month:'2026-02',reason:'Check a fresh company month.'});
    const zero=await createBudgetActualSeal(f,f.admin,f.reviewer,{month:'2026-02',balances:[]});
    const empty=await post(session,event.action,{...data,seal:zero.groupPin},opening);
    assert.equal(empty.result.set.close.netIncomeCents,'0');assert.deepEqual(empty.result.set.accounts,[]);
    return 'attached February’s sealed $160 company profit, prevented a second source from replacing it, and separately retained an independently closed zero month.';
  });
}
