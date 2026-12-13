import assert from 'node:assert/strict';
import {seedManagement} from '../../dist/tests/helpers/fixture-management-path.js';
import {exercise} from './management-statements-team.mjs';
import {checkUnit} from './management-statements-check-unit.mjs';

export async function verify(harness){
  return exercise(harness,seedManagement,async({result,detail,article})=>{
    const {statement}=result;assert.equal(statement.dimension,'center');
    const amount=(code,account)=>statement.groups.find(g=>g.key===code).accounts.find(row=>row.code===account).amountCents;
    assert.equal(amount('SERVICE','6100'),'400');assert.equal(amount('INSTALL','6100'),'-400');
    assert.equal(amount('SERVICE','5000'),'20000');assert.equal(amount('INSTALL','5000'),'40000');
    assert.equal(amount(null,'4000'),'35000');assert.equal(statement.source.sha256,detail.workbook.close.seal.sha256);
    await checkUnit(article,'Cost center','SERVICE','6100',['$4.00']);
    await checkUnit(article,'Cost center','INSTALL','6100',['−$4.00']);
    return 'reopened both centers’ direct costs and opposing $4 gross entries, and retained the $350 unassigned revenue against its original monthly source.';
  });
}
