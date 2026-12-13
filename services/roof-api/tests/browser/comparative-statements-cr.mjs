import assert from 'node:assert/strict';
import {seedComparison} from '../../dist/tests/helpers/fixture-comparative-path.js';
import {exercise} from './comparative-statements-team.mjs';
import {act} from './comparative-statements-driver.mjs';

export async function verify(harness){
  return exercise(harness,seedComparison,async({event,result,detail,session})=>{
    const {register}=result, threshold=register.threshold;
    const expected=detail.history.findLast(e=>e.action==='calculate_variances').result.rows.filter(row=>{
      const delta=BigInt(row.changeCents),absolute=delta<0n?-delta:delta,prior=BigInt(row.priorCents);
      return absolute>0n&&((BigInt(threshold.amountCents)>0n&&absolute>=BigInt(threshold.amountCents))||
        (threshold.basisPoints>0&&prior>0n&&absolute*10000n>=BigInt(threshold.basisPoints)*prior));
    }).map(row=>row.code);
    assert.deepEqual(register.rows.map(row=>row.code),expected);assert.ok(expected.length>0);
    await act(session,'set_materiality',{amountCents:'0',basisPoints:3000,reason:'Compare the exact thirty percent reporting boundary.'});
    const alternative=await act(session,'list_material_exceptions',{reason:'Review the full exception population at thirty percent.'});
    const codes=alternative.result.register.rows.map(row=>row.code);
    assert.ok(codes.includes('1110'));assert.ok(codes.includes('1000'));assert.ok(!codes.includes('4000'));
    return 'recomputed the complete material exception list, included the renamed receivable exactly at a 30% threshold, and excluded a 25% revenue movement.';
  });
}
