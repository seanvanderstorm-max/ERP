import assert from 'node:assert/strict';
import {measures} from '../../dist/src/operating-baselines/definitions.js';
import {baselineExample} from '../../dist/tests/helpers/baseline-example.js';
import {branchAId,branchA2Id} from '../../dist/tests/helpers/principals.js';

export async function checkWeekOutcomesBrowser({phase,key,db,login,errors}){
  const m=measures.find(item=>item.key===key),fixture=await baselineExample(db,m,true);
  const {page}=await login('weekly-outcome-reviewer');
  await page.getByText('Operating baselines',{exact:true}).click();
  await page.getByLabel('Operating branch').selectOption(branchAId);
  await page.getByLabel('Operating measure',{exact:true}).selectOption(key);
  await page.getByLabel('Operating cutoff date').fill('2025-02-07');
  await page.getByText('Compare operating weeks',{exact:true}).click();
  await page.getByText('Review against a time target',{exact:true}).click();
  const target=page.getByLabel('Target duration'),apply=page.getByRole('button',{name:'Review time target',exact:true});
  await target.fill(m.to?'3':'42');await apply.click();
  const region=page.getByRole('region',{name:'Time target results',exact:true});
  const outcome=region.getByRole('combobox',{name:/^Observation outcome/});
  await region.getByRole('table').waitFor();
  await outcome.waitFor();assert.equal(await outcome.inputValue(),'over');
  await outcome.selectOption('within');
  await region.getByText('No observations were within the target.',{exact:true}).waitFor();
  await region.getByLabel('Week to inspect').selectOption('previous');
  const list=region.getByRole('list',{name:'Measured observations',exact:true});
  await list.getByText(new RegExp(fixture.id)).waitFor();
  await list.getByText('Source revisions',{exact:true}).click();
  await list.getByRole('list',{name:'Retained source revisions'}).waitFor();
  await outcome.selectOption('all');
  await region.getByText(m.to?'Showing 1–2 of 2 observations, longest first.':'Showing 1–1 of 1 observations, longest first.',{exact:true}).waitFor();
  assert.equal(await list.locator(':scope > li').count(),m.to?2:1);
  await target.fill(String(fixture.hours));await apply.click();
  await region.getByText('All measured stays were within the target.').waitFor();
  await outcome.selectOption('within');
  await list.getByText(new RegExp(fixture.id)).waitFor();
  if(phase==='P9AFM')assert.ok(await region.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Observation outcomes overflowed the phone');
  await page.getByLabel('Operating branch').selectOption(branchA2Id);
  assert.equal(await list.count(),0);assert.deepEqual(errors,[]);
  console.log(phase+' signed-in Chromium reconciled weekly outcomes for '+m.title+', checked an entirely on-time week and opened its source revisions.');
}
