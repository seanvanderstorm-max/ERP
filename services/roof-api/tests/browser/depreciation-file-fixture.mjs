import assert from 'node:assert/strict';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function enterCarrierStatement(page,fixture,{revision=1,cap,reference}){
  const statement=page.getByRole('region',{name:'Carrier settlement statement',exact:true});
  if(revision===1)await button(statement,'Open carrier settlement statement').click();
  await button(statement,revision===1?'Enter carrier settlement statement':'Revise settlement statement').click();
  await statement.getByLabel('Statement source reference',{exact:true}).fill(reference);
  await statement.getByLabel('Statement date',{exact:true}).fill(fixture.claim.data.lossDate);
  await statement.getByLabel('Stated prior payments',{exact:true}).fill('0.00');
  await statement.getByLabel('Recoverable depreciation',{exact:true}).fill(cap??'');
  const saved=await savedCommand(page,'/v1/claims/'+fixture.claim.id+'/carrier-statement',()=>button(statement,'Save settlement statement').click());
  const event=saved.event;assert.equal(event.revision,revision);return event;
}
export const depreciationPanel=page=>page.getByRole('region',{name:'Depreciation collection file',exact:true});
export async function openDepreciationFrom(page,fixture,selected,reviewSources){
  const area=depreciationPanel(page),base='/v1/claims/'+fixture.claim.id+'/depreciation-file';
  await button(area,'Open depreciation collection file').click();
  const [response]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===base+'/sources'),
    button(area,'Browse carrier statements').click()]);
  assert.equal(response.status(),200,await response.text());
  const select=area.getByRole('combobox',{name:'Carrier statement revision',exact:true});
  if(reviewSources)await reviewSources({area,select,items:(await response.json()).items});
  await select.selectOption(String(selected.revision));
  const {event}=await savedCommand(page,base,()=>button(area,'Start depreciation file').click());
  return {area,base,opening:event,selected};
}
