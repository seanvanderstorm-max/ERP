import assert from 'node:assert/strict';
import {seedComparison} from '../../dist/tests/helpers/fixture-comparative-path.js';
import {exercise} from './comparative-statements-team.mjs';
import {act,openComparison,post} from './comparative-statements-driver.mjs';

export async function verify(harness){
  return exercise(harness,seedComparison,({event,result,detail})=>{
    const preparers=detail.history.filter(e=>['designate_cash','classify_movement','record_noncash_pair'].includes(e.action));
    assert.ok(preparers.length>=6);assert.ok(preparers.every(e=>e.actor!==event.actor));
    assert.deepEqual(result.cashCodes,['1000']);assert.equal(result.noncashPairs[0].amountCents,'5000');
    const split=result.classifications.find(r=>r.code==='1500');
    assert.equal(split.treatment,'documented_split');assert.equal(split.bucket,'mixed');
    assert.equal(split.sourceReference,'Equipment after financed purchase');
    assert.match(result.basisSha256,/^[a-f0-9]{64}$/);
    return 'removed the $50 financed equipment purchase, allocated its remaining $80 outflow across two activities and required independent review of the signed amounts and supporting workpaper.';
  },async state=>{
    const {admin,session,action,data,head}=state;
    await openComparison(admin,head.workbookId);
    const values={code:'1500',bucket:'mixed',treatment:'documented_split',sourceReference:'Equipment after financed purchase',
      operatingCents:'2000',investingCents:'-10000',financingCents:'0',reason:'Allocate the remaining equipment cash movement after the $50 debt-financed exchange.'};
    await post(admin,'classify_movement',{...values,investingCents:'-9900'},head,409);
    state.head=await act(admin,'classify_movement',values);
    assert.equal(state.head.result.remainingCashEffectCents,'-8000');
    assert.deepEqual(state.head.result.components.map(r=>[r.bucket,r.cashEffectCents]),[['operating','2000'],['investing','-10000']]);
    await post(admin,action,data,state.head,409);
    await openComparison(session,state.head.workbookId);
  });
}
