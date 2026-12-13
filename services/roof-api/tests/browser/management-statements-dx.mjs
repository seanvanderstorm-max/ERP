import assert from 'node:assert/strict';
import {seedManagement} from '../../dist/tests/helpers/fixture-management-path.js';
import {exercise} from './management-statements-team.mjs';

export async function verify(harness){
  return exercise(harness,seedManagement,({result})=>{
    const {rows,totals}=result.coverage;
    for(const row of rows)assert.equal(BigInt(row.allocatedCents)+BigInt(row.unassignedCents),BigInt(row.companyCents));
    assert.equal(rows.find(r=>r.account==='4000').unassignedCents,'35000');
    assert.equal(rows.find(r=>r.account==='6000').unassignedCents,'10000');
    assert.equal(rows.find(r=>r.account==='6100').coverage,'supported');
    assert.equal(totals.company.netIncomeCents,'16000');
    return 'recomputed each account’s assigned and unassigned amounts, kept $350 of revenue and $100 of overhead open and distinguished the supported zero-net account.';
  });
}
