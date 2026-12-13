import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {navigateToCollectionJob} from './collection-dispute-fixture.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {factsPanel} from './wip-contract-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function recordCostSource(page,fixture,input){
  const {system='Accounts payable',account='Texas operating company',vendor='Trinity Roofing Labor',ref,line='1',
    kind='invoice',category='labor',serviceDate,accountingDate,amount,description='Roof installation crew labor.',prior=null,reason=''}=input;
  const path='/v1/jobs/'+fixture.job.id+'/wip-workpaper/cost-sources',area=factsPanel(page).getByRole('region',{name:'Job cost sources',exact:true});
  if(await button(area,'Open job cost sources').count())await button(area,'Open job cost sources').click();
  if(prior){
    const record=area.getByRole('listitem').filter({hasText:system}).filter({hasText:ref});
    await button(record,'Open cost source '+ref+' · '+line).click();
    const opened=area.getByRole('region',{name:'Opened cost source '+ref+' · '+line,exact:true});
    await opened.getByRole('region',{name:'Recorded cost source edition '+(prior.event.revision+1),exact:true}).waitFor();
    await button(opened,'Revise job cost source').click();
    await area.getByLabel('Cost source revision reason',{exact:true}).fill(reason);
  }else await button(area,'Record job cost source').click();
  for(const [label,value] of [['Accounting system',system],['Accounting account reference',account],['Cost vendor',vendor],['Invoice or credit reference',ref],
    ['Cost line reference',line],['Service date',serviceDate??''],['Accounting date',accountingDate],['Source cost amount',amount]])
    await area.getByLabel(label,{exact:true}).fill(value);
  await area.getByRole('combobox',{name:'Cost evidence type',exact:true}).selectOption(kind);
  await area.getByRole('combobox',{name:'Source cost category',exact:true}).selectOption(category);
  await area.getByRole('textbox',{name:'Cost source description',exact:true}).fill(description);
  const statement=[system,account,vendor,ref,line,serviceDate,accountingDate,amount,description].join('\n');
  await area.getByLabel('External evidence reference',{exact:true}).fill(system+' '+ref+' line '+line);
  await area.getByLabel('Evidence SHA-256',{exact:true}).fill(createHash('sha256').update(statement).digest('hex'));
  const {event}=await savedCommand(page,prior?path+'/'+prior.event.sourceId:path,()=>button(area,'Save job cost source').click());
  return {area,path,event,ref,line,system,amount,description};
}
export async function verifyCostSources(page,fixture,items,subject='cost-source-controller'){
  const events=[];
  await withClaimReviewer(page,fixture,async reviewer=>{
    const facts=factsPanel(reviewer);await button(facts,'Open contract facts').click();
    const area=facts.getByRole('region',{name:'Job cost sources',exact:true});await button(area,'Open job cost sources').click();
    for(const item of items){
      const record=area.getByRole('listitem').filter({hasText:item.system}).filter({hasText:item.ref});
      await button(record,'Open cost source '+item.ref+' · '+item.line).click();
      await area.getByLabel('Cost source review reason',{exact:true}).fill('Read '+item.system+' original '+item.ref+' and compared the job, amount and dates.');
      const {event}=await savedCommand(reviewer,item.path+'/'+item.event.sourceId,()=>button(area,'Verify job cost source').click());
      assert.notEqual(event.actor,item.event.actor);events.push(event);
      await area.getByLabel('Cost source review reason',{exact:true}).waitFor({state:'detached'});
    }
  },subject,navigateToCollectionJob);
  return events;
}
export async function selectCostInventory(page,fixture,setup,items){
  const area=setup.panel.getByRole('region',{name:'Job cost inventory',exact:true});
  const path='/v1/jobs/'+fixture.job.id+'/wip-workpaper/cost-inventories/'+setup.assignment.cutoff;
  await button(area,'Open job cost inventory').click();
  const candidates=await readOnClick(page,path+'/candidates',button(area,'Browse available cost sources'));
  for(const item of items)await area.getByRole('checkbox',{name:'Select cost '+item.ref+' · '+item.line,exact:true}).check();
  const {event}=await savedCommand(page,path,()=>button(area,'Save job cost inventory').click());
  return {area,path,candidates,event};
}
