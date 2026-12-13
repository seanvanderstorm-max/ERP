import assert from 'node:assert/strict';
import {seedManagement} from '../../dist/tests/helpers/fixture-management-path.js';
import {exercise} from './management-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedManagement,({result,detail})=>{
    const {rows,company,seal}=result.chart;
    assert.equal(company.revenueCents,'100000');assert.equal(company.costOfSalesCents,'60000');
    assert.equal(company.expenseCents,'24000');assert.equal(company.grossProfitCents,'40000');assert.equal(company.netIncomeCents,'16000');
    assert.equal(rows.find(r=>r.code==='6100').amountCents,'0');
    assert.ok(rows.every(r=>['income','expense','cost_of_sales'].includes(r.classification)));
    assert.equal(seal.sha256,detail.workbook.close.seal.sha256);
    return 'tied $1,000 revenue, $600 direct cost and $240 overhead to the $160 company profit and retained a genuine zero-balance expense account.';
  });
}
