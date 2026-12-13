import assert from 'node:assert/strict';
import {seedComparison} from '../../dist/tests/helpers/fixture-comparative-path.js';
import {exercise} from './comparative-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedComparison,({event,result,detail})=>{
    const {prior,current}=result.statement;
    assert.equal(prior.assetsCents,'160000');assert.equal(current.assetsCents,'210000');
    assert.equal(current.liabilitiesCents,'78000');assert.equal(current.equityCents,'132000');
    assert.equal(BigInt(current.liabilitiesCents)+BigInt(current.equityCents),BigInt(current.assetsCents));
    return 'reconciled the February balance sheet to $2,100 of assets, $780 of liabilities and $1,320 of equity, alongside January assets of $1,600.';
  });
}
