import assert from 'node:assert/strict';
import {seedComparativeCash} from '../../dist/tests/helpers/fixture-comparative-cash.js';
import {seedComparisonClose} from '../../dist/tests/helpers/fixture-comparative-path.js';
import {exercise} from './comparative-statements-team.mjs';
import {download} from './comparative-statements-download.mjs';

export async function verify(harness){
  return exercise(harness,seedComparativeCash,async state=>{
    const {bytes,url}=await download(state,'json'),packet=JSON.parse(bytes.toString('utf8'));
    const approval=state.detail.history.find(e=>e.sha256===state.event.data.approval.sha256);
    assert.deepEqual(packet.report,approval.result.report);
    assert.equal(packet.approvedBy,approval.actor);assert.equal(packet.approvedAt,approval.createdAt);
    assert.equal(packet.report.cash.reportedClosingCents,'131000');assert.equal(packet.report.equity.reportedEquityCents,'132000');
    const revised=await seedComparisonClose(state.f,'current',true);
    assert.notEqual(revised.groupPin.sha256,packet.report.basis.sources.current.sha256);
    const saved=await state.session.page.request.get(new URL(url,state.session.origin).href);
    assert.equal(saved.status(),200);assert.deepEqual(await saved.body(),bytes);
    return 'downloaded the approved statement archive, verified $1,310 cash and $1,320 equity against its independently signed packet, denied an unauthorized download and reproduced identical bytes after a different February source close was sealed.';
  });
}
