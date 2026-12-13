import assert from 'node:assert/strict';
import {measures} from '../../dist/src/operating-baselines/definitions.js';
import {baselineExample} from '../../dist/tests/helpers/baseline-example.js';
import {branchAId} from '../../dist/tests/helpers/principals.js';

export async function checkRecordWeeksBrowser({phase,key,db,login,errors}){
  const m=measures.find(item=>item.key===key),fixture=await baselineExample(db,m,true);
  const {page}=await login('weekly-record-reviewer');
  await page.getByText('Operating baselines',{exact:true}).click();
  await page.getByLabel('Operating branch').selectOption(branchAId);
  await page.getByLabel('Operating measure',{exact:true}).selectOption(key);
  await page.getByLabel('Operating cutoff date').fill('2025-02-07');
  await page.getByText('Compare operating weeks',{exact:true}).click();
  await page.getByText('Review against a time target',{exact:true}).click();
  await page.getByLabel('Target duration').fill(m.to?'3':'42');
  await page.getByRole('button',{name:'Review time target',exact:true}).click();
  const region=page.getByRole('region',{name:'Time target results'});
  await region.getByLabel('Week to inspect').selectOption('previous');
  await region.getByRole('combobox',{name:/^Observation outcome/}).selectOption('within');
  await region.getByRole('button',{name:'Group by record'}).click();
  const summary=region.getByRole('region',{name:'Weekly record summary'});
  const input=summary.getByRole('searchbox',{name:'Find a record'}),list=summary.getByRole('list',{name:'Records by total time over target'});
  const caption=await list.getByRole('button').innerText();
  const term=caption.startsWith('PO-')?caption.split(' · ')[0].toLowerCase():fixture.id.toUpperCase();
  await input.fill(term);await input.press('Enter');
  await summary.getByText(/1 record · 1 observation matching/).waitFor();
  await list.getByRole('button').click();
  await summary.getByRole('button',{name:'Compare this record across weeks'}).click();
  const comparison=summary.getByRole('region',{name:'Record week comparison'});
  await comparison.getByText(m.to?'Total time over target decreased by 5 hr.':'Total time over target increased by 24 hr.',{exact:true}).waitFor();
  for(const [name,count] of [['Previous week',m.to?2:1],['Selected week',1]]){
    const section=comparison.getByRole('region',{name,exact:true});
    await section.getByRole('button',{name:'View visits ('+count+')',exact:true}).click();
    const visits=section.getByRole('list',{name:'Measured observations'});
    await visits.waitFor();assert.equal(await visits.locator(':scope > li').count(),count);
    await visits.getByText('Source revisions',{exact:true}).last().click();
    await visits.getByRole('list',{name:'Retained source revisions'}).waitFor();
    if(caption.startsWith('PO-'))assert.ok((await visits.innerText()).includes(caption.split(' · ')[0]));
  }
  if(phase==='P9AQX')assert.ok(await comparison.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Comparison overflowed the phone');
  await summary.getByRole('button',{name:'Return to filtered visits'}).click();
  const filtered=summary.getByRole('list',{name:'Measured observations'});
  await filtered.waitFor();assert.equal(await filtered.locator(':scope > li').count(),1);
  await summary.getByRole('button',{name:'Back to records'}).click();
  assert.equal(await input.inputValue(),term);
  await list.getByText('Record '+fixture.id,{exact:true}).waitFor();assert.deepEqual(errors,[]);
  console.log(phase+' signed-in Chromium compared both weeks for '+m.title+', opened visits and source revisions from each cutoff, and returned to the original filtered record search.');
}
