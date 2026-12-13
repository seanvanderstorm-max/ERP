import assert from 'node:assert/strict';
import {seedComparativeCash} from '../../dist/tests/helpers/fixture-comparative-cash.js';
import {exercise} from './comparative-statements-team.mjs';
import {seedComparison} from '../../dist/tests/helpers/fixture-comparative-path.js';
import {act,openComparison,pin} from './comparative-statements-driver.mjs';

export async function verify(harness){
  return exercise(harness,seedComparativeCash,async({result,f,session})=>{
    assert.equal(result.netFlowCents,'-8000');const asset=result.rows.find(row=>row.code==='1500');
    assert.equal(asset.grossEffectCents,'-13000');assert.equal(asset.excludedNoncashCents,'-5000');
    const prior=await seedComparison(f,'P9CY'),reason='Review independently documented equipment cash movements.';
    let head=await f.saveComparison('classify_movement',{code:'1500',bucket:'mixed',treatment:'documented_split',
      sourceReference:'Commercial roofing lift disbursement and recovery',operatingCents:'2000',investingCents:'-10000',financingCents:'0',reason},prior.head);
    const reviewed=await f.saveComparison('review_cash_basis',{reason},head,'reviewer');
    const frozen=await f.saveComparison('freeze_comparison_basis',{review:pin(reviewed),reason},reviewed);
    const opening=await f.saveComparison('open_cash_bridge',{basis:pin(frozen),reason},frozen);
    const data={opening:pin(opening),reason};
    head=await f.saveComparison('calculate_operating_cash',data,opening);
    assert.equal(head.result.netFlowCents,'37000');
    await openComparison(session,head.workbookId);
    const alternative=await act(session,'calculate_investing_cash',data);
    assert.equal(alternative.result.netFlowCents,'-10000');
    assert.equal(BigInt(head.result.netFlowCents)+BigInt(alternative.result.netFlowCents),27000n);
    return 'reported $80 in investing cash after the $50 financed purchase and traced a separately documented equipment split into $370 operating cash and $100 investing outflow, preserving combined cash flow.';
  });
}
