import assert from 'node:assert/strict';
import {seedComparison} from '../../dist/tests/helpers/fixture-comparative-path.js';
import {exercise} from './comparative-statements-team.mjs';
import {post} from './comparative-statements-driver.mjs';
import {seedComparisonClose} from '../../dist/tests/helpers/fixture-comparative-path.js';

export async function verify(harness){
  return exercise(harness,seedComparison,async({event,result,detail,f,session})=>{
    const prior=detail.workbook.priorClose,current=result.set.currentClose;
    assert.equal(current.month,'2026-02');assert.equal(current.seal.sha256,event.data.seal.sha256);
    assert.equal(prior.netIncomeCents,'30000');assert.equal(current.netIncomeCents,'38000');
    assert.notEqual(prior.evidenceSha256,current.evidenceSha256);
    const opening=await post(session,'create_comparison',{title:'First comparison for a new company',currentMonth:'2026-02',reason:'Rehearse both certified zero months.'});
    const firstZero=await seedComparisonClose(f,'prior',true),lastZero=await seedComparisonClose(f,'current',true);
    const priorZero=await post(session,'attach_prior_close',{seal:firstZero.groupPin,reason:'Retain independently certified zero in January.'},opening);
    const next=await post(session,'attach_current_close',{seal:lastZero.groupPin,reason:'Retain independently certified zero in February.'},priorZero);
    assert.equal(priorZero.result.set.priorClose.documentedZero,true);assert.equal(next.result.set.currentClose.documentedZero,true);
    assert.equal(next.result.set.currentClose.netIncomeCents,'0');
    return 'refused reusing January as February, compared $380 earnings with January’s $300 and separately distinguished two independently certified zero months from missing figures.';
  },({session,action,data,head,events})=>post(session,action,{...data,seal:events.P9CI.data.seal},head,409));
}
