import assert from 'node:assert/strict';
import {makeAcceptedPosition} from './wip-position-fixture.mjs';
import {saveRollforward} from './wip-rollforward-fixture.mjs';
import {freezeCutoff,reviewCloseAction} from './wip-close-fixture.mjs';
import {makeReviewedControl} from './wip-control-fixture.mjs';
import {waitForStaffSessionWindow} from './independent-claim-reviewer.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyFreezeReopen(page,fixture){
  const position=await makeAcceptedPosition(page,fixture);
  const roll=await saveRollforward(page,position,'Anchor the first accepted closing position.');
  const first=await freezeCutoff(page,fixture,position),{area,path}=first;
  const correction='Reopen the cutoff to enter the dated QuickBooks control omitted from the original close.';
  await area.getByRole('textbox',{name:'Reopening correction reason',exact:true}).fill(correction);
  const {event:requested}=await savedCommand(page,path,()=>button(area,'Request cutoff reopening').click());
  const approved=await reviewCloseAction(page,fixture,position,{subject:'cutoff-reopening-controller',reopen:true,reason:'Checked the missing control report and authorize the documented correction.'});
  assert.notEqual(approved.actor,requested.actor);
  assert.equal((await readOnClick(page,path,button(area,'Refresh cutoff close'))).status,'reopened');
  await waitForStaffSessionWindow(page);
  const control=await makeReviewedControl(page,fixture,{position});
  const second=await freezeCutoff(page,fixture,position,{subject:'corrected-cutoff-close-reviewer',
    reason:'Freeze the corrected cutoff with the new QuickBooks report and its $15.37 reconciliation.'});
  assert.ok(second.frozen.revision>first.frozen.revision);assert.notEqual(second.frozen.sha256,first.frozen.sha256);
  await area.getByLabel('Close edition',{exact:true}).fill(String(second.frozen.revision));
  const newest=await readOnClick(page,path+'/revisions/'+second.frozen.revision,button(area,'Open historical cutoff close'));
  assert.equal(newest.event.sha256,second.frozen.sha256);
  const history=area.getByRole('region',{name:'Historical cutoff close',exact:true});
  const linked=await readOnClick(page,control.path+'/revisions/'+control.accepted.revision,button(history,'Open cutoff external control'));
  assert.equal(linked.event.sha256,control.accepted.sha256);
  const prior=await readOnClick(page,path+'/revisions/'+first.frozen.revision,button(history,'Open original frozen cutoff'));
  assert.equal(prior.event.sha256,first.frozen.sha256);
  await area.getByLabel('Close edition',{exact:true}).fill(String(first.frozen.revision));
  await readOnClick(page,path+'/revisions/'+first.frozen.revision,button(area,'Open historical cutoff close'));
  await history.getByText(first.frozen.sha256,{exact:true}).first().waitFor();
  assert.equal(await button(history,'Open cutoff external control').count(),0);
  const originalPosition=await readOnClick(page,position.path+'/revisions/'+position.accepted.revision,button(history,'Open cutoff position'));
  assert.equal(originalPosition.event.sha256,position.accepted.sha256);
  const originalRoll=await readOnClick(page,roll.path+'/revisions/'+roll.event.revision,button(history,'Open cutoff rollforward'));
  assert.equal(originalRoll.event.sha256,roll.event.sha256);
  console.log('P7KR signed-in Chromium froze an independently reviewed cutoff, obtained separate approval to reopen it, then froze a corrected edition carrying the missing QuickBooks report and a $15.37 difference. The first freeze retained its original position and rollforward with their exact checksums.');
}
