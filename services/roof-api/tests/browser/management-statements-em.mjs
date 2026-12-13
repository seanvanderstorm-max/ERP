import assert from 'node:assert/strict';
import {seedManagementAdjustments} from '../../dist/tests/helpers/fixture-management-adjustments.js';
import {exercise} from './management-statements-team.mjs';
import {checkUnit} from './management-statements-check-unit.mjs';

export async function verify(harness){
  return exercise(harness,seedManagementAdjustments,async({result,article})=>{
    const amount=(account,center)=>result.rows.find(row=>row.account===account&&row.center===center);
    const service=amount('5000','SERVICE'),install=amount('5000','INSTALL');
    assert.equal(service.originalCents,'20000');assert.equal(service.amountCents,'17500');
    assert.equal(install.originalCents,'40000');assert.equal(install.amountCents,'42500');
    await checkUnit(article,'Cost center','SERVICE','5000',['$200.00','−$25.00','$175.00']);
    await checkUnit(article,'Cost center','INSTALL','5000',['$400.00','$25.00','$425.00']);
    assert.equal(result.company.netIncomeCents,'16000');assert.equal(amount('4000',null).amountCents,'35000');
    for(const account of new Set(result.rows.map(row=>row.account))){
      assert.equal(result.rows.filter(row=>row.account===account).reduce((n,r)=>n+BigInt(r.adjustmentCents),0n),0n);
    }
    return 'verified that the reversed transfer canceled out and that the remaining $25 moved direct cost from service to installation, yielding $175 and $425 with $160 company profit.';
  });
}
