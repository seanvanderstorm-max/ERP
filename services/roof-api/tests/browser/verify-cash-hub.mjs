import assert from 'node:assert/strict';
export async function verifyCashHub({login}){
  const {page}=await login('cash-controller',{open:false});
  const nav=page.getByRole('navigation',{name:'Main navigation'});
  assert.equal(await nav.getByRole('button',{name:'Cash preparation',exact:true}).count(),0);
  await nav.getByRole('button',{name:'Cash forecast',exact:true}).click();
  const tabs=page.getByRole('tablist',{name:'Cash workspace sections'});
  await tabs.getByRole('tab',{name:'13-week forecast'}).waitFor();
  await tabs.getByRole('tab',{name:'Payments received'}).click();
  await page.getByRole('button',{name:'Record payment received',exact:true}).click();
  await page.getByLabel('Cash title',{exact:true}).fill('Retain this payment draft');
  await tabs.getByRole('tab',{name:'Job budget vs. actuals'}).click();
  await page.getByRole('table',{name:'Job costs at the selected cutoff'}).waitFor();
  const result=page.waitForResponse(r=>new URL(r.url()).pathname==='/v1/job-costs/budget-actuals'&&r.status()===200);
  await page.getByRole('button',{name:'Show job costs',exact:true}).click();await result;
  await tabs.getByRole('tab',{name:'Payments received'}).click();
  assert.equal(await page.getByLabel('Cash title',{exact:true}).inputValue(),'Retain this payment draft');
  await page.getByRole('button',{name:/cancel/i}).first().click();
  await page.getByRole('button',{name:'Payment settings',exact:true}).click();
  await page.getByRole('button',{name:'New payment policy',exact:true}).waitFor();
  await page.getByRole('tab',{name:'Invoice applications',exact:true}).click();
  await page.getByRole('button',{name:'Prepare invoice application',exact:true}).waitFor();
  return 'verified the single cash workspace, retained payment draft, invoice applications, accessible payment settings and cutoff-based job-cost comparison';
}
