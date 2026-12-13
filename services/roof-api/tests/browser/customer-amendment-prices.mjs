import assert from 'node:assert/strict';
import {allocateRoofLine,createPricedAmendment,fillPriceLine,openPricedAmendment,savePricing} from './amendment-price-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyAmendmentPrices(page,fixture){
  const state=await createPricedAmendment(page,fixture);
  const firstTable=state.pricing.getByRole('table',{name:'Amendment price breakdown',exact:true});
  for(const [label,amount] of [['Additions','$40.00'],['Deductions','$5.00'],['Quoted alternates','$16.00'],['Net change','$35.00']]){
    const row=firstTable.getByRole('row').filter({has:page.getByRole('rowheader',{name:label,exact:true})});
    await row.getByRole('cell',{name:amount,exact:true}).waitFor();
  }

  await button(state.area,'Draft customer amendment').click();
  await state.area.getByRole('combobox',{name:'Supplement edition',exact:true}).selectOption(state.supplement.saved.edition.id);
  await state.area.getByLabel('Amendment title').fill('Second ventilation proposal');
  await state.area.getByLabel('Amendment description').fill('A second change sharing the same source line.');
  const {event:second}=await savedCommand(page,state.path,()=>button(state.area,'Save amendment draft').click());
  let pricing=await openPricedAmendment(page,state,second);
  await button(pricing,'Prepare amendment pricing').click();
  await fillPriceLine(pricing,1,'REWORK','Separate installation allowance','10.00');
  await allocateRoofLine(pricing,1,state,'8.01');
  await pricing.getByLabel('Pricing note').fill('Checked source line balance.');
  await button(pricing,'Save amendment pricing').click();
  await pricing.getByRole('alert').filter({hasText:'Allocated amounts exceed the available balance for RF.'}).waitFor();
  await pricing.getByLabel('Source allocation 1',{exact:true}).fill('8.00');
  const secondPriced=await savePricing(page,pricing,state,second,'Uses only the remaining eight dollars.');
  assert.equal(secondPriced.pricing.items[0].sourceAllocation.amountCents,'800');
  const one=await openPricedAmendment(page,state,state.draft);
  await button(one,'Revise amendment pricing').click();
  await one.getByLabel('Source allocation 1',{exact:true}).fill('10.00');
  const corrected=await savePricing(page,one,state,state.draft,'Released two dollars from the original source reservation.');
  assert.equal(corrected.pricing.items[0].sourceAllocation.amountCents,'1000');
  assert.deepEqual(corrected.pricing.totals,state.priced.pricing.totals);
  await button(state.area,'View amendment history').click();
  const old=state.area.getByRole('region',{name:'Amendment revision history',exact:true})
    .getByRole('article',{name:'Amendment revision 2',exact:true});
  await old.getByText('Compare base scope to the replacement proposal.',{exact:false}).waitFor();
  assert.ok((await old.innerText()).includes('$12.00'));
  pricing=await openPricedAmendment(page,state,second);
  await button(pricing,'Revise amendment pricing').click();
  await pricing.getByLabel('Source allocation 1',{exact:true}).fill('10.00');
  const used=await savePricing(page,pricing,state,second,'Reserved the remaining two dollars after the first amendment was corrected.');
  assert.equal(used.pricing.items[0].sourceAllocation.amountCents,'1000');
  assert.equal(BigInt(used.pricing.items[0].sourceAllocation.amountCents)+BigInt(corrected.pricing.items[0].sourceAllocation.amountCents),2000n);
  console.log('P7HW signed-in Chromium priced additions, deductions and quoted alternatives separately, rejected a reservation one cent over the source balance across two drafts, and reused the exact cents released by a correction while retaining the first pricing history.');
}
