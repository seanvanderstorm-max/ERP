import assert from 'node:assert/strict';
import {measures} from '../../dist/src/operating-baselines/definitions.js';
import {baselineExample} from '../../dist/tests/helpers/baseline-example.js';
import {branchAId,branchA2Id} from '../../dist/tests/helpers/principals.js';

export async function checkTargetHistoryBrowser({phase,key,db,login,errors}){
  const m=measures.find(item=>item.key===key);
  const fixture=await baselineExample(db,m,true);
  const {page}=await login('weekly-history-viewer');
  await page.getByText('Operating baselines',{exact:true}).click();
  async function open(branch){
    await page.getByLabel('Operating branch').selectOption(branch);
    await page.getByLabel('Operating measure',{exact:true}).selectOption(key);
    await page.getByLabel('Operating cutoff date').fill('2025-02-07');
    await page.getByText('Compare operating weeks',{exact:true}).click();
    await page.getByText('Review against a time target',{exact:true}).click();
    await page.getByLabel('Target duration').fill(m.to?'3':'42');
    await page.getByRole('button',{name:'Review time target',exact:true}).click();
    await page.getByText('View target history',{exact:true}).click();
  }
  await open(branchAId);
  const region=page.getByRole('region',{name:'Operating target history',exact:true});
  const selectedRow=region.getByRole('row').filter({has:page.getByRole('button',{name:'Review week ending 2025-02-07'})});
  await selectedRow.waitFor();
  assert.deepEqual(await selectedRow.getByRole('cell').allTextContents(),['1','1','100%']);
  await page.getByLabel('History length').selectOption('13');
  await region.getByRole('button',{name:'Review week ending 2024-11-15'}).waitFor();
  assert.equal(await region.getByRole('row').count(),14);
  if(phase==='P9UB')assert.ok(await region.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'History table must fit the phone');
  await region.getByText('Compare with the preceding period',{exact:true}).click();
  const comparison=region.getByRole('region',{name:'Target period comparison',exact:true});
  await comparison.getByRole('table').waitFor();
  assert.equal(await comparison.getByRole('row').count(),3);
  await comparison.getByText('2024-11-09 to 2025-02-07',{exact:true}).waitFor();
  await comparison.getByRole('button',{name:'Review earlier weeks'}).click();
  await region.getByRole('button',{name:'Review week ending 2024-11-08',exact:true}).waitFor();
  await page.getByRole('button',{name:'Return to selected history'}).click();
  await region.getByRole('button',{name:'Review week ending 2025-02-07',exact:true}).waitFor();

  await region.getByText('Records over target in multiple weeks',{exact:true}).click();
  if(m.to){
    const recurring=region.getByRole('region',{name:'Recurring records',exact:true});
    await recurring.getByText('1 record exceeded the target in at least two weeks.').waitFor();
    await recurring.getByText('Source revisions',{exact:true}).click();
    await recurring.getByRole('list',{name:'Retained source revisions'}).waitFor();
  }
  await region.getByText('Records over target in multiple weeks',{exact:true}).click();

  await region.getByRole('button',{name:'Review week ending 2025-01-31'}).click();
  await page.getByText('Reviewing week ending 2025-01-31.',{exact:false}).waitFor();
  const detail=page.getByRole('region',{name:'Time target results',exact:true});
  if(m.to)await detail.getByText(new RegExp(fixture.id)).waitFor();
  else await detail.getByText('All measured stays were within the target.').waitFor();
  await page.getByRole('button',{name:'Return to reporting week'}).click();
  await detail.getByText(new RegExp(fixture.id)).waitFor();
  await detail.getByText('Source revisions',{exact:true}).click();
  await detail.getByRole('list',{name:'Retained source revisions'}).waitFor();
  await page.getByRole('button',{name:'Save reviewed target for me'}).click();
  await page.getByText('Target saved for this branch and measure.').waitFor();
  await page.getByText('My saved time targets',{exact:true}).click();
  const list=page.getByRole('region',{name:'Saved target list'});
  await list.getByRole('button',{name:'Compare my saved targets'}).click();
  await list.getByLabel('Saved target periods').selectOption('13');
  await list.getByText('Over target out of total observations · two 13-week periods',{exact:true}).waitFor();
  await list.getByRole('button',{name:m.title,exact:true}).click();
  await region.getByRole('button',{name:'Review week ending 2024-11-15',exact:true}).waitFor();
  assert.equal(await page.getByLabel('History length').inputValue(),'13');

  await open(branchA2Id);
  await region.getByText('No observations in this period.').waitFor();
  assert.deepEqual(errors,[]);
  console.log(phase+' signed-in Chromium reviewed target history for '+m.title+', opened a historical week, traced source revisions and checked the empty branch.');
}
