import assert from 'node:assert/strict';
import {forecastFixture} from '../../dist/tests/helpers/wip-forecast-detail.js';
import {observedCost} from '../../dist/tests/helpers/wip-cost-inventory.js';
import {wipSaved} from '../../dist/tests/helpers/wip-workpaper.js';

export async function verifyJobCostEntry({login}){
  const f=await forecastFixture();
  try{await checkCost(f,login);}finally{await f.close();}
}

async function checkCost(f,login){
  const forecast=wipSaved(await f.post(f.F,f.prepare(await f.forecastState())));
  const operator=await login('job-cost-editor',{open:false});
  const {ctx,page}=operator;
  const {job}=f;
  async function atCutoff(p){
    const field=p.getByLabel('Job reporting cutoff');await field.fill(f.cutoff);
    assert.equal(await field.inputValue(),f.cutoff);
    const [response]=await Promise.all([
      p.waitForResponse(r=>new URL(r.url()).pathname==='/v1/job-costs/budget-actuals',{timeout:60000}),
      p.getByRole('button',{name:'Show job costs',exact:true}).click()
    ]);
    assert.equal(response.status(),200,await response.text());
    const body=await response.json();assert.equal(body.cutoff,f.cutoff);
    return body.items.find(row=>row.jobId===job.id);
  }
  async function openCosts(p){
    await p.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Cash forecast',exact:true}).click();
    await p.getByRole('tab',{name:'Job budget vs. actuals'}).click();
    await p.getByRole('rowheader',{name:new RegExp(job.number)}).waitFor();
  }
  await openCosts(page);
  const current=await atCutoff(page);
  assert.equal(current.actualCents,forecast.totals.actualCents);
  assert.equal(current.actualSource.sha256,forecast.sha256);
  await f.record(observedCost({reference:'POST-FORECAST',amountCents:'17100',sourceSystem:'RoofUs first operating period'}));
  const incomplete=await atCutoff(page);
  assert.ok(['incomplete','needs_refresh'].includes(incomplete.actualStatus),incomplete.actualStatus);
  assert.equal(incomplete.actualCents,null);assert.equal(incomplete.varianceCents,null);
  const row=page.getByRole('row').filter({has:page.getByRole('rowheader',{name:new RegExp(job.number)})});
  await row.getByText(incomplete.actualStatus==='incomplete'?'Some job costs have not been reviewed':'Update the cost review for this cutoff',{exact:false}).waitFor();
  await page.getByRole('button',{name:'Add job cost for '+job.name,exact:true}).click();
  const jobField=page.getByRole('combobox',{name:'Cost job',exact:true});await jobField.waitFor();
  assert.equal(await jobField.inputValue(),job.id);
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  await page.getByRole('button',{name:'Add job cost for '+job.name,exact:true}).waitFor();
  const reader=await login('job-cost-reader',{grants:ctx.grants.filter(g=>g!=='cost:write'),open:false});
  await openCosts(reader.page);
  assert.equal(await reader.page.getByRole('button',{name:/Add job cost for/}).count(),0);
}
