import assert from 'node:assert/strict';
import {seedComparison} from '../../dist/tests/helpers/fixture-comparative-path.js';
import {exercise} from './comparative-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedComparison,({event,result,detail})=>{
    const {basis}=result;
    assert.equal(result.set.state,'frozen');assert.equal(result.set.frozenBasis,basis.basisSha256);
    assert.equal(detail.workbook.priorClose.seal.sha256,basis.sources.prior.sha256);
    assert.equal(detail.workbook.currentClose.seal.sha256,basis.sources.current.sha256);
    assert.equal(detail.history.find(e=>e.sha256===event.data.review.sha256).result.basisSha256,basis.basisSha256);
    return 'froze the reviewed cash flow basis with both monthly source editions and checked the independent reviewer fingerprint.';
  });
}
