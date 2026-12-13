import assert from 'node:assert/strict';
import {seedManagementAdjustments} from '../../dist/tests/helpers/fixture-management-adjustments.js';
import {managementClose} from '../../dist/tests/helpers/fixture-management-path.js';
import {exercise} from './management-statements-team.mjs';
import {download} from './management-statements-download.mjs';
import {checkContext} from './management-statements-check-context.mjs';
import {checkComparativeDownload} from './management-statements-compare-export.mjs';
import {verify as verifyComparativeJSON} from './comparative-statements-dn.mjs';

export async function verify(harness){
  return exercise(harness,seedManagementAdjustments,async state=>{
    const {bytes,url}=await download(state,'json'),archive=JSON.parse(bytes.toString('utf8'));
    assert.equal(archive.report.company.netIncomeCents,'16000');assert.equal(archive.packetSha256,state.result.packetSha256);
    const approval=state.detail.history.find(e=>e.sha256===archive.approval.sha256);
    assert.equal(archive.approvedBy,approval.actor);assert.notEqual(archive.preparedBy,archive.approvedBy);
    const context=archive.report.reportingContext;
    checkContext(context,state.detail,state.session.ctx.entityId);
    const submitted=state.events.P9EB.result.basis.reportingContext;
    assert.deepEqual(context,{...submitted,policy:{...submitted.policy,submission:context.policy.submission,approval:context.policy.approval}});
    assert.equal(context.policy.submission.sha256,state.events.P9EB.sha256);
    assert.equal(context.policy.approval.sha256,state.events.P9EC.sha256);
    const revised=await managementClose(state.f,'2026-02',true);
    assert.notEqual(state.detail.workbook.close.seal.sha256,revised.groupPin.sha256);
    const reply=await state.session.page.request.get(new URL(url,state.session.origin).href);
    assert.equal(reply.status(),200);assert.deepEqual(await reply.body(),bytes);
    await checkComparativeDownload(harness,'P9DN',verifyComparativeJSON);
    return 'downloaded the approved $160 management archive, reproduced identical bytes after another February close, verified the frozen book, period, and policy, and downloaded the existing comparative archive with its original fingerprint and filename.';
  });
}
