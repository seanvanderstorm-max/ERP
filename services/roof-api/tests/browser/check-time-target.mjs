import assert from 'node:assert/strict';
import {measures} from '../../dist/src/operating-baselines/definitions.js';
import {baselineExample} from '../../dist/tests/helpers/baseline-example.js';
import {branchAId,branchA2Id} from '../../dist/tests/helpers/principals.js';

export async function checkTimeTargetBrowser({phase,key,db,login,errors}){
  const measure=measures.find(m=>m.key===key);
  const fixture=await baselineExample(db,measure,true);
  const {page}=await login('time-target-reviewer');
  await page.getByText('Operating baselines',{exact:true}).click();
  async function open(branch){
    await page.getByLabel('Operating branch').selectOption(branch);
    await page.getByLabel('Operating measure',{exact:true}).selectOption(key);
    await page.getByLabel('Operating cutoff date').fill('2025-02-07');
    await page.getByText('Compare operating weeks',{exact:true}).click();
    await page.getByText('Review against a time target',{exact:true}).click();
    await page.getByLabel('Target duration').fill(measure.to?'3':'42');
    await page.getByRole('button',{name:'Review time target',exact:true}).click();
  }
  await open(branchAId);
  const result=page.getByRole('region',{name:'Time target results',exact:true});
  const row=result.getByRole('row').filter({has:page.getByRole('rowheader',{name:'Over target',exact:true})});
  await row.waitFor();
  await result.getByText('Share over target changed by +'+(measure.to?'50':'100')+' percentage points.').waitFor();
  const durationRow=result.getByRole('row').filter({has:page.getByRole('rowheader',{name:'Combined time above target',exact:true})});
  assert.deepEqual(await durationRow.getByRole('cell').allTextContents(),measure.to?['6 hr','1 hr']:['0 min','24 hr']);
  await page.getByRole('button',{name:'Save reviewed target for me'}).click();
  await page.getByText('Target saved for this branch and measure.').waitFor();
  assert.deepEqual(await row.getByRole('cell').allTextContents(),[measure.to?'1':'0','1']);
  await result.getByText(new RegExp('Record '+fixture.id)).waitFor();
  await result.getByText('Source revisions',{exact:true}).click();
  await result.getByRole('list',{name:'Retained source revisions'}).waitFor();
  if(['purchase_record','purchase_issue','material_receipt','delivery_case'].includes(measure.source.record))
    await result.getByText(/PO-[0-9]+/).first().waitFor();
  await result.getByLabel('Week to inspect').selectOption('previous');
  if(measure.to)await result.getByText('6 hr over target',{exact:false}).waitFor();
  else await result.getByText('All measured stays were within the target.').waitFor();
  await page.getByLabel('Target duration').fill(String(fixture.hours));
  await page.getByRole('button',{name:'Review time target',exact:true}).click();
  await result.getByText('All measured stays were within the target.').waitFor();
  if(phase==='P9QG'){
    assert.ok(await result.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Time target report must fit the phone screen');
  }
  await open(branchA2Id);
  await result.getByText('No observations for this week.').waitFor();
  assert.equal(await result.getByText(new RegExp(fixture.id)).count(),0);
  assert.equal(await page.getByRole('button',{name:'Use my target'}).count(),0);
  await page.getByLabel('Operating branch').selectOption(branchAId);
  await page.getByLabel('Operating cutoff date').fill('2025-02-07');
  await page.getByText('My saved time targets',{exact:true}).click();
  const list=page.getByRole('region',{name:'Saved target list'});
  await list.getByRole('button',{name:'Compare my saved targets'}).click();
  const savedRow=list.getByRole('row').filter({has:page.getByRole('button',{name:measure.title,exact:true})});
  await savedRow.waitFor();
  assert.deepEqual(await savedRow.getByRole('cell').allTextContents(),[measure.to?'180':'2,520',measure.to?'1 of 2':'0 of 1','1 of 1']);
  await savedRow.getByRole('button',{name:measure.title,exact:true}).click();
  await result.getByText(new RegExp('Record '+fixture.id)).waitFor();
  await page.getByRole('button',{name:'Clear saved target'}).click();
  await page.getByText('Saved target cleared.').waitFor();
  assert.deepEqual(errors,[]);
  console.log(phase+' signed-in Chromium reviewed the time target for '+measure.title+', reconciled both weeks, opened source revisions, and checked the empty branch.');
}
