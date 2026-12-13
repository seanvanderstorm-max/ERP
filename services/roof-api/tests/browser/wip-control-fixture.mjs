import assert from 'node:assert/strict';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {navigateToCollectionJob} from './collection-dispute-fixture.mjs';
import {makeAcceptedPosition} from './wip-position-fixture.mjs';
import {locateStaffCutoff} from './wip-measurement-fixture.mjs';
import {sampleSignedFile} from './sample-signed-file.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function makeReviewedControl(page,fixture,{position=null,cutoff,amount='3015.37',reference='QB Work in Progress 421',subject='external-control-reviewer'}={}){
  position??=await makeAcceptedPosition(page,fixture,{cutoff});
  const area=position.area.getByRole('region',{name:'External control comparison',exact:true}),path=position.path+'/control',day=position.cutoff;
  const opener=button(area,'Open external control comparison').or(button(area,'Refresh external control comparison'));
  await readOnClick(page,path,opener);
  const doc=await sampleSignedFile(page,fixture,'external-accounting-control',
    reference+'\nSource: QuickBooks, Texas operating company\nReport through '+day+' in USD. Overbilling positive: $'+amount+'.');
  const save=button(area,'Save external control'),form=save.locator('xpath=ancestor::form[1]');
  for(const [label,value] of [['Control source system','QuickBooks'],['Control account reference','Texas operating company'],
    ['Control report reference',reference],['Control through date',day],['Control report date',day],['External control amount',amount]])
    await form.getByLabel(label,{exact:true}).fill(value);
  await form.getByRole('combobox',{name:'Control sign convention',exact:true}).selectOption('overbilling_positive');
  await form.getByRole('textbox',{name:'Control source reason',exact:true}).fill('Read the dated job report. The report presents overbilling as a positive amount.');
  await form.getByRole('combobox',{name:'External control evidence',exact:true}).selectOption('job_document');
  await form.getByRole('combobox',{name:'Signed job document',exact:true}).selectOption(doc.document.id);
  await form.getByRole('combobox',{name:'Signed document version',exact:true}).selectOption(doc.version.id);
  const {event:recorded}=await savedCommand(page,path,()=>save.click());
  let accepted;
  await withClaimReviewer(page,fixture,async staff=>{
    const panel=await locateStaffCutoff(staff,day),p=panel.getByRole('region',{name:'Contract position',exact:true});
    await button(p,'Open contract position').click();
    const review=p.getByRole('region',{name:'External control comparison',exact:true});
    await button(review,'Open external control comparison').click();
    await review.getByRole('textbox',{name:'Control review reason',exact:true}).fill('Reviewed the original report, its sign convention and unrounded difference against the accepted position.');
    accepted=(await savedCommand(staff,path,()=>button(review,'Accept external control').click())).event;
  },subject,navigateToCollectionJob);
  assert.notEqual(accepted.actor,recorded.actor);
  const report=await readOnClick(page,path,button(area,'Refresh external control comparison'));
  return {position,area,path,day,recorded,accepted,report,doc};
}
