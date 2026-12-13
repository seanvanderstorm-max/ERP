import assert from 'node:assert/strict';
import {measures} from '../../dist/src/operating-baselines/definitions.js';
import {baselineExample} from '../../dist/tests/helpers/baseline-example.js';
import {branchAId,branchA2Id} from '../../dist/tests/helpers/principals.js';

export async function checkPeriodRecordsBrowser({phase,key,db,login,errors}){
  const m=measures.find(item=>item.key===key);
  await baselineExample(db,m,true);
  const {page}=await login('period-record-viewer');
  await page.getByText('Operating baselines',{exact:true}).click();
  async function open(branch){
    await page.getByLabel('Operating branch').selectOption(branch);
    await page.getByLabel('Operating measure',{exact:true}).selectOption(key);
    await page.getByLabel('Operating cutoff date').fill('2025-02-07');
    await page.getByText('Compare operating weeks',{exact:true}).click();
    await page.getByText('Review against a time target',{exact:true}).click();
    await page.getByLabel('Target duration').fill('0');
    await page.getByRole('button',{name:'Review time target',exact:true}).click();
    await page.getByText('View target history',{exact:true}).click();
    await page.getByLabel('History length').selectOption('4');
    await page.getByText('Compare with the preceding period',{exact:true}).click();
  }
  await open(branchAId);
  const comparison=page.getByRole('region',{name:'Target period comparison',exact:true});
  const counts=comparison.getByRole('button',{name:/^Review (records over|over only)/});
  await counts.first().waitFor();
  let found=0;
  for(const b of await counts.all()){
    if((await b.innerText())!=='1 record')continue;
    found++;await b.click();
    const group=page.getByRole('region',{name:'Period record review',exact:true});
    await group.getByText('1 record in this group.').waitFor();
    await group.getByRole('button').first().click();
    const list=group.getByRole('list',{name:'Weekly evidence',exact:true});
    await list.waitFor();assert.equal(await list.getByRole('listitem').count(),8);
    if(phase==='P9XW')assert.ok(await group.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Phone record review overflow');
    await list.getByText('Source revisions',{exact:true}).first().click();
    await list.getByRole('list',{name:'Retained source revisions'}).waitFor();
  }
  assert.equal(found,1);
  await open(branchA2Id);
  await counts.first().click();
  await page.getByText('0 records in this group.').waitFor();
  assert.deepEqual(errors,[]);
  console.log(phase+' signed-in Chromium reconciled period records for '+m.title+', opened weekly evidence and retained revisions, and checked the empty branch.');
}
