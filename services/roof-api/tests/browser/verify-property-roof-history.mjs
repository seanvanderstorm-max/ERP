import assert from 'node:assert/strict';
import {button,field,roofReportBrowser} from './roof-report-browser.mjs';

await roofReportBrowser(async({page,f,section,jobAtSameSite,offsite,login,detail})=>{
  const north=await section('North membrane'),south=await section('South standing seam');
  const second=await jobAtSameSite('HIST-SECOND');
  const oldSource='Original turnover document kept by the building manager';
  const oldest=await north.save('P7DJ',{source:oldSource},second);
  for(let i=1;i<=11;i++)await north.save('P7DJ',{source:'North field record '+i});
  await south.save('P7DJ',{source:'South commissioning pack'});
  const outside=await section('Private annex roof',await offsite(),'offsite');
  await outside.save('P7DJ',{source:'Outside-branch installation record'});
  await login();
  await button(page.getByRole('article').filter({hasText:f.job.number}),'Open job').click();
  await page.locator('summary').filter({hasText:'Roof sections'}).click();
  await button(page,'Property roof history').click();
  const region=page.getByRole('region',{name:'Property roof history',exact:true});
  const rows=region.getByRole('article');await rows.first().waitFor();
  const read=(predicate)=>page.waitForResponse(r=>{
    const url=new URL(r.url());return r.request().method()==='GET'&&url.pathname.endsWith('/roof-sections/timeline')&&predicate(url.searchParams);
  });
  await field(region,'History entries per page').selectOption('10');
  await field(region,'History activity').selectOption('installation');
  const [first]=await Promise.all([read(q=>q.get('kind')==='installation'&&q.get('sectionId')===north.id&&q.get('limit')==='10'),
    field(region,'Roof section filter').selectOption(north.id)]);
  assert.equal(first.status(),200,await first.text());
  const firstPage=await first.json();assert.equal(firstPage.items.length,10);
  assert.ok(firstPage.items.every(row=>row.sectionId===north.id&&row.event.kind==='installation'));
  const [next]=await Promise.all([read(q=>Boolean(q.get('cursor'))),button(region,'Next history page').click()]);
  assert.equal(next.status(),200,await next.text());
  const nextPage=await next.json();assert.equal(nextPage.items.length,2);assert.equal(nextPage.nextCursor,null);
  assert.ok(nextPage.items.some(r=>r.event.id===oldest.id&&r.sourceJobId===second.id));
  const target=rows.filter({hasText:second.number});await target.waitFor();
  assert.equal(await rows.count(),2);assert.equal(await region.getByText('Private annex roof',{exact:true}).count(),0);
  await detail(region,target,oldest,oldSource,'Back to property roof history');
  await rows.filter({hasText:second.number}).waitFor();
  assert.equal(await field(region,'Roof section filter').inputValue(),north.id);
  assert.equal(await field(region,'History activity').inputValue(),'installation');
  assert.equal(await button(region,'Previous history page').isEnabled(),true);
  const [empty]=await Promise.all([read(q=>q.get('kind')==='retire'),field(region,'History activity').selectOption('retire')]);
  assert.deepEqual((await empty.json()).items,[]);
  await button(region,'Next history page').waitFor();
  await page.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Open source entry'));
  assert.equal(await button(region,'Previous history page').isEnabled(),false);
});
console.log('P7EJ read-only Chromium verified property-scoped filtered pagination, exact original evidence from a second job, return navigation and an empty result.');
