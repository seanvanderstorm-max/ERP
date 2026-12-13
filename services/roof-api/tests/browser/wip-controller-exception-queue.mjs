import assert from 'node:assert/strict';
import {afterToday} from './collection-promise-fixture.mjs';
import {makeOpenReconcilingItem} from './wip-reconciling-fixture.mjs';
import {externalProof} from './wip-billing-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyControllerExceptionQueue(page,fixture){
  const earlier=afterToday(-1),today=afterToday(0);
  const item=await makeOpenReconcilingItem(page,fixture,{cutoff:earlier,owner:'Tonya at the Texas controller desk',dueDate:today});
  const branch=fixture.ctx.branchIds[0],path='/v1/branches/'+branch+'/wip-controller-exceptions';
  await button(page.getByRole('navigation',{name:'Main navigation',exact:true}),'Jobs').click();
  await button(page,'Controller workpaper exceptions').click();
  const queue=page.getByRole('region',{name:'Controller workpaper exceptions',exact:true});
  async function find(day,status,owner,kind='all'){
    await queue.getByLabel('Workpaper exception branch',{exact:true}).selectOption(branch);
    await queue.getByLabel('Workpaper exception cutoff',{exact:true}).fill(day);
    await queue.getByLabel('Workpaper exception status',{exact:true}).selectOption(status);
    await queue.getByLabel('Workpaper exception kind',{exact:true}).selectOption(kind);
    await queue.getByLabel('Workpaper exception owner',{exact:true}).fill(owner);
    return (await readOnClick(page,path,button(queue,'Find workpaper exceptions'))).items;
  }
  const all=await find(earlier,'open','');
  assert.ok(!all.some(row=>row.kind==='control_difference'&&row.jobId===fixture.job.id));
  assert.equal((await find(earlier,'open','Unassigned to this desk')).length,0);
  const [entry]=await find(today,'open','Tonya','reconciling_item');
  assert.equal(entry.jobId,fixture.job.id);assert.equal(entry.owner,item.owner);assert.equal(entry.dueDate,item.due);
  assert.equal(entry.amountCents,'1537');assert.equal(entry.source.sha256,item.event.sha256);
  const row=queue.getByRole('article').filter({hasText:item.owner});
  await button(row,'Open workpaper exception').click();
  const proof=page.getByRole('region',{name:'Exception source edition',exact:true});
  await proof.getByText(item.request,{exact:true}).waitFor();
  const source=await readOnClick(page,item.control.path+'/revisions/'+item.control.accepted.revision,button(proof,'Open original control comparison'));
  assert.equal(source.event.sha256,item.control.accepted.sha256);
  await button(page,'Resolve reconciling item').click();
  const save=button(page,'Save item disposition'),form=save.locator('xpath=ancestor::form[1]');
  await form.getByLabel('Item disposition',{exact:true}).selectOption('reconciled');
  await form.getByLabel('Disposition date',{exact:true}).fill(today);
  await form.getByRole('textbox',{name:'Disposition reason',exact:true}).fill('Matched the controller’s dated $15.37 journal entry.');
  await externalProof(form,'Original controller receipt TONYA-15-37, QuickBooks detail for cutoff '+today+'.');
  const {event:resolution}=await savedCommand(page,item.path+'/'+item.event.itemId,()=>save.click());
  await button(page,'Back to workpaper exceptions').click();
  assert.equal((await find(today,'open','Tonya','reconciling_item')).length,0);
  const [resolved]=await find(today,'resolved','Tonya','reconciling_item');
  assert.equal(resolved.source.sha256,resolution.sha256);
  const [prior]=await find(earlier,'open','Tonya','reconciling_item');
  assert.equal(prior.source.sha256,item.event.sha256);
  await button(queue.getByRole('article').filter({hasText:item.owner}),'Open workpaper exception').click();
  await proof.getByText(item.event.sha256,{exact:true}).first().waitFor();
  console.log('P7KS signed-in Chromium filtered the branch controller queue by cutoff, owner and open or resolved status. The $15.37 item reopened its actual workpaper and original control. Its dated resolution cleared today’s open list while the earlier cutoff preserved the original request.');
}
