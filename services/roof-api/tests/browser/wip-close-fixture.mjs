import assert from 'node:assert/strict';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {navigateToCollectionJob} from './collection-dispute-fixture.mjs';
import {locateStaffCutoff} from './wip-measurement-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function reviewCloseAction(page,fixture,position,{reopen=false,subject,reason}){
  const path=position.path+'/close';let result;
  await withClaimReviewer(page,fixture,async staff=>{
    const panel=await locateStaffCutoff(staff,position.cutoff),p=panel.getByRole('region',{name:'Contract position',exact:true});
    await button(p,'Open contract position').click();
    const area=p.getByRole('region',{name:'Cutoff close',exact:true});await button(area,'Open cutoff close').click();
    await area.getByRole('textbox',{name:reopen?'Reopening review reason':'Close review reason',exact:true}).fill(reason);
    result=(await savedCommand(staff,path,()=>button(area,reopen?'Approve cutoff reopening':'Freeze cutoff').click())).event;
  },subject,navigateToCollectionJob);
  return result;
}

export async function freezeCutoff(page,fixture,position,{subject='cutoff-close-reviewer',reason='Freeze the accepted position, saved rollforward and dated outstanding evidence.'}={}){
  const path=position.path+'/close',area=position.area.getByRole('region',{name:'Cutoff close',exact:true});
  const open=button(area,'Open cutoff close').or(button(area,'Refresh cutoff close'));
  const report=await readOnClick(page,path,open);
  await area.getByRole('textbox',{name:'Close preparation reason',exact:true}).fill(reason);
  const {event:prepared}=await savedCommand(page,path,()=>button(area,'Prepare cutoff close').click());
  const frozen=await reviewCloseAction(page,fixture,position,{subject,reason:'Independently checked accepted source editions and recorded open items before freezing.'});
  assert.notEqual(frozen.actor,prepared.actor);
  const final=await readOnClick(page,path,button(area,'Refresh cutoff close'));
  assert.equal(final.status,'frozen');assert.equal(final.frozen.sha256,frozen.sha256);
  return {area,path,report,prepared,frozen,final};
}
