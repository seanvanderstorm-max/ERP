import assert from 'node:assert/strict';
import {afterToday} from './collection-promise-fixture.mjs';
import {createWipAssignment,assignAtCutoff} from './wip-assignment-fixture.mjs';
import {openAndSavePriceBridge,readOnClick} from './wip-bridge-fixture.mjs';
import {recordSignedJobChange,verifySignedJobChange} from './wip-change-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyPriceEffectiveDates(page,fixture){
  const today=afterToday(0),before=afterToday(-1),effective=afterToday(-3),firstSigned=afterToday(-5);
  const setup=await createWipAssignment(page,fixture,{cutoff:before});
  const initial=await recordSignedJobChange(page,fixture,{ref:'CO-44',amount:'12500.00',description:'Signed roof access addition.',
    signedDate:firstSigned,effectiveDate:effective,privateDocument:true});
  const original=await verifySignedJobChange(page,fixture,initial);
  const retained=await openAndSavePriceBridge(page,fixture,setup);
  assert.equal(retained.event.data.closingCents,'11250000');
  const corrected=await recordSignedJobChange(page,fixture,{ref:'CO-44',amount:'0.00',description:'Customer rescinded the access addition.',
    signedDate:before,effectiveDate:today,prior:initial,revisionReason:'Signed rescission takes effect the next day.'});
  const rescission=await verifySignedJobChange(page,fixture,corrected);
  const assignment=await assignAtCutoff(page,fixture,setup.panel,setup.policy,today);
  const now=await openAndSavePriceBridge(page,fixture,{...setup,assignment});
  assert.equal(now.event.data.closingCents,'10000000');
  const dateArea=now.panel;
  await dateArea.getByLabel('Earlier price cutoff',{exact:true}).fill(before);
  const report=await readOnClick(page,now.path+'/effective-dates',button(dateArea,'Compare change effective dates'));
  const history=dateArea.getByRole('region',{name:'Price changes between cutoffs',exact:true});
  const c=report.comparison;
  assert.deepEqual([c.from.cutoff,c.from.closingCents,c.from.saved.sha256,c.to.cutoff,c.to.closingCents,c.to.saved.sha256],
    [before,'11250000',retained.event.sha256,today,'10000000',now.event.sha256]);
  assert.deepEqual([c.openingDeltaCents,c.changeDeltaCents,c.closingDeltaCents],['0','-1250000','-1250000']);
  const move=c.movements.find(m=>m.before?.sha256===original.sha256);assert.ok(move);
  assert.deepEqual([move.kind,move.beforeCents,move.afterCents,move.deltaCents],['revised','1250000','0','-1250000']);
  assert.deepEqual([move.before.signedDate,move.before.effectiveDate,move.before.verifiedAt],[firstSigned,effective,original.createdAt]);
  assert.deepEqual([move.after.sha256,move.after.signedDate,move.after.effectiveDate,move.after.verifiedAt],[rescission.sha256,before,today,rescission.createdAt]);
  const earlier=history.getByRole('region',{name:'Earlier price basis',exact:true}),later=history.getByRole('region',{name:'Later price basis',exact:true});
  await earlier.getByText(/112,?500\.00/).first().waitFor();await later.getByText(/100,?000\.00/).first().waitFor();
  await button(history,'Open earlier signed source CO-44').click();await history.getByText(initial.description,{exact:true}).waitFor();
  await button(history,'Open later signed source CO-44').click();await history.getByText(corrected.description,{exact:true}).waitFor();
  await button(history,'Open saved price bridge '+before).click();
  await history.getByRole('region',{name:'Saved bridge at compared cutoff',exact:true}).getByText(retained.event.sha256,{exact:true}).waitFor();
  console.log('P7JU signed-in Chromium traced the $12,500 signed addition and dated rescission to their distinct effective dates, opened both original source editions and verified the retained $112,500 bridge alongside the later $100,000 price.');
}
