import assert from 'node:assert/strict';
import {seedManagement} from '../../dist/tests/helpers/fixture-management-path.js';
import {exercise} from './management-statements-team.mjs';
import {post} from './management-statements-driver.mjs';
import {checkContext} from './management-statements-check-context.mjs';

export async function verify(harness){
  return exercise(harness,seedManagement,async({session,event,result,detail,events})=>{
    const basis=result.basis;
    checkContext(basis.reportingContext,detail,session.ctx.entityId);
    assert.equal(detail.workbook.state,'submitted');assert.equal(basis.company.netIncomeCents,'16000');
    assert.equal(basis.coverage.rows.find(r=>r.account==='4000').unassignedCents,'35000');
    assert.equal(basis.coverage.rows.find(r=>r.account==='6000').unassignedCents,'24000');
    assert.equal(basis.seal.sha256,detail.workbook.close.seal.sha256);assert.match(basis.basisSha256,/^[a-f0-9]{64}$/);
    await post(session,'assign_direct_costs',events.P9DU.data,event,409);
    return 'submitted the support for $160 company earnings with $350 revenue and $240 overhead explicitly unassigned, and blocked edits to the submitted basis.';
  });
}
