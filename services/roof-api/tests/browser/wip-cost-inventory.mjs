import assert from 'node:assert/strict';
import {afterToday} from './collection-promise-fixture.mjs';
import {createWipAssignment} from './wip-assignment-fixture.mjs';
import {recordCostSource,verifyCostSources,selectCostInventory} from './wip-cost-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyCostInventory(page,fixture){
  const cutoff=afterToday(-1),setup=await createWipAssignment(page,fixture,{cutoff});
  const terms={ref:'INV-730',serviceDate:afterToday(-3),accountingDate:cutoff,amount:'32000.00'};
  const crew=await recordCostSource(page,fixture,terms);
  const mirror=await recordCostSource(page,fixture,{...terms,system:'Production ledger',account:'Texas job costs'});
  const credit=await recordCostSource(page,fixture,{...terms,ref:'CR-731',kind:'credit',amount:'-500.00',description:'Supplier credited the agreed field labor adjustment.'});
  const later=await recordCostSource(page,fixture,{...terms,ref:'INV-740',accountingDate:afterToday(0),amount:'2000.00',description:'Labor entered after cutoff.'});
  const verified=await verifyCostSources(page,fixture,[crew,mirror,credit,later]);
  const {area,path,event,candidates}=await selectCostInventory(page,fixture,setup,[crew,credit]);
  assert.equal(event.totalCents,'3150000');assert.equal(event.items.length,2);
  assert.equal(candidates.items.length,2);
  const labor=candidates.items.find(group=>group.reports.some(r=>r.sha256===verified[0].sha256));assert.ok(labor);
  assert.deepEqual(labor.reports.map(r=>r.sha256).sort(),[verified[0].sha256,verified[1].sha256].sort());
  assert.ok(!JSON.stringify(candidates).includes(verified[3].sha256));
  const adjustment=await recordCostSource(page,fixture,{...terms,ref:'CR-731',kind:'credit',amount:'-650.00',prior:credit,
    description:'Corrected credit memo includes another $150 of labor.',reason:'Use the corrected signed credit memo.'});
  const [newCredit]=await verifyCostSources(page,fixture,[adjustment],'review-corrected-credit');
  const old=await readOnClick(page,path+'/revisions/1',button(area,'Open cost inventory edition'));
  assert.equal(old.event.sha256,event.sha256);
  assert.equal(old.event.totalCents,'3150000');assert.ok(JSON.stringify(old.event.items).includes(verified[2].sha256));
  assert.ok(!JSON.stringify(old.event.items).includes(newCredit.sha256));
  const historic=area.getByRole('region',{name:'Historical job cost inventory',exact:true});
  await button(historic,'Inspect reports INV-730 · 1').click();
  for(const source of [crew,mirror]){
    await button(historic,'Open cost evidence '+source.system+' · INV-730 · 1').click();
    await historic.getByRole('region',{name:'Original cost source evidence',exact:true}).getByText(source.event.data.evidence.sha256,{exact:true}).waitFor();
  }
  console.log('P7JV signed-in Chromium selected $32,000 of labor reported by two systems once, applied a separate $500 credit and excluded a later $2,000 cost. The $31,500 inventory and both original reports reopened after a corrected $650 credit was verified.');
}
