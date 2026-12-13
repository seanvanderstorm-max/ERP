import assert from 'node:assert/strict';
import {afterToday} from './collection-promise-fixture.mjs';
import {navigateToCollectionJob} from './collection-dispute-fixture.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {factsPanel} from './wip-contract-fixture.mjs';
import {assembleCostInventory,saveWholeCostClassification} from './wip-classification-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';
import {createHash} from 'node:crypto';

const categories=['Labor','Materials','Subcontract','Equipment','Overhead','Other'];
export async function enterPublishedForecast(page,area,path,{labor='45000.00',materialCommitment='3000.00',materialEstimate='0.00',overheadEstimate='0.00',reason=null,beforeSave=null}={}){
  for(const cat of categories){
    const estimates={Labor:labor,Materials:materialEstimate,Overhead:overheadEstimate};
    const est=estimates[cat]??'0.00',commit=cat==='Materials'?materialCommitment:'0.00';
    let basis='Reviewed scope and open orders; no additional '+cat.toLowerCase()+' costs expected.';
    if(cat==='Labor')basis=labor.startsWith('-')?'Crew forecast includes pending credits expected on a disputed labor package.':'Crew leader’s hours remaining times the agreed labor rate.';
    if(cat==='Materials')basis=Number(materialEstimate)>0?'Purchasing forecast includes outstanding orders and additional material quantities.':'Reviewed open purchase order covers all remaining materials.';
    if(cat==='Overhead'&&Number(overheadEstimate)!==0)basis='Office administration in the gross forecast is excluded by policy.';
    for(const [label,amount] of [['Eligible commitment ',commit],['Remaining estimate ',est],['Eligible remaining estimate ',cat==='Overhead'?'0.00':est]])
      await area.getByLabel(label+cat,{exact:true}).fill(amount);
    await area.getByRole('textbox',{name:'Forecast basis '+cat,exact:true}).fill(basis);
  }
  if(reason)await area.getByLabel('Forecast revision reason',{exact:true}).fill(reason);
  if(beforeSave)await beforeSave();
  return (await savedCommand(page,path,()=>button(area,'Save cost forecast').click())).event;
}
export async function makePublishedForecast(page,fixture,{cutoff=afterToday(0),labor='45000.00',materialEstimate='0.00',overheadEstimate='0.00',setup=null}={}){
  const state=await assembleCostInventory(page,fixture,[{ref:'CREW-32',category:'labor',amount:'32000.00',description:'Eligible job labor per verified crew ticket.'}],{cutoff,setup});
  const classification=await saveWholeCostClassification(page,fixture,state,[{rule:'CREW',disposition:'eligible',reason:'Direct installation labor under the approved named policy.'}]);
  await classification.area.getByRole('region',{name:'Saved cost classification edition 1',exact:true}).waitFor();
  const work='/v1/jobs/'+fixture.job.id+'/wip-workpaper',path=work+'/forecasts/'+cutoff,register=work+'/commitments';
  const area=state.setup.panel.getByRole('region',{name:'Cost forecast',exact:true});
  await button(area,'Open cost forecast').click();await button(area,'Open commitment register').click();await button(area,'Record commitment').click();
  for(const [label,value] of [['Commitment system','Purchasing ledger'],['Commitment account reference','Texas operating company'],['Commitment vendor','Roofing Supply'],
    ['Commitment reference','PO-730'],['Commitment line reference','1'],['Commitment date',cutoff],['Commitment balance date',cutoff],['Original commitment amount','5000.00'],
    ['Remaining commitment amount','3000.00'],['Commitment description','Unreceived roofing panels on the open vendor order.'],
    ['External evidence reference','Vendor open order statement PO-730'],['Evidence SHA-256',createHash('sha256').update('PO-730 original 5000 outstanding 3000').digest('hex')]])
    await area.getByLabel(label,{exact:true}).fill(value);
  await area.getByRole('combobox',{name:'Commitment type',exact:true}).selectOption('purchase_order');
  await area.getByRole('combobox',{name:'Commitment cost category',exact:true}).selectOption('materials');
  const {event:observed}=await savedCommand(page,register,()=>button(area,'Save commitment').click());
  let verified;
  await withClaimReviewer(page,fixture,async reviewer=>{
    const facts=factsPanel(reviewer);await button(facts,'Open contract facts').click();
    const assignment=facts.getByRole('region',{name:'WIP policy assignment',exact:true});
    await assignment.getByLabel('Workpaper cutoff date',{exact:true}).fill(cutoff);await button(assignment,'Open WIP cutoff').click();
    const finance=assignment.getByRole('region',{name:'Cost forecast',exact:true});await button(finance,'Open cost forecast').click();
    await button(finance,'Open commitment register').click();await button(finance,'Open commitment PO-730 · 1').click();
    await finance.getByRole('textbox',{name:'Commitment review reason',exact:true}).fill('Independently reconciled original order and remaining vendor statement.');
    verified=(await savedCommand(reviewer,register+'/'+observed.sourceId,()=>button(finance,'Verify commitment').click())).event;
  },'wip-commitment-controller',navigateToCollectionJob);
  assert.notEqual(verified.actor,observed.actor);
  const current=await readOnClick(page,path,button(area,'Refresh cost forecast'));
  const event=await enterPublishedForecast(page,area,path,{labor,materialEstimate,overheadEstimate});
  return {state,setup:state.setup,classification,area,path,current,observed,verified,event,cutoff};
}
