import assert from 'node:assert/strict';
import {button,field,roofReportBrowser,ref} from './roof-report-browser.mjs';

await roofReportBrowser(async({page,f,section,offsite,login,detail})=>{
  const north=await section('North service roof'),target=await section('West addition');
  await north.seed('P7DW');
  for(let i=1;i<=11;i++)await north.save('P7EA',{scope:'Routine cleanout '+i,owner:'Inside scheduler'});
  await target.seed('P7EA');
  const confirm='Site manager approved the amended appointment window';
  const moved=await target.save('P7EB',{confirmedBy:confirm});
  const missed=await section('South parapet');await missed.seed('P7ED');
  const followText='Confirm south parapet access with facilities';
  const follow=await missed.save('P7EE',{outcome:ref('P7ED'),action:followText});
  const privateSection=await section('Restricted annex',await offsite(),'offsite');await privateSection.seed('P7EA');
  await login();await button(page,'Maintenance visits').click();
  const region=page.getByRole('region',{name:'Maintenance visits',exact:true}),rows=region.getByRole('article');
  const read=predicate=>page.waitForResponse(r=>{
    const u=new URL(r.url());return r.request().method()==='GET'&&u.pathname==='/v1/roof-maintenance-obligations'&&predicate(u.searchParams);
  });
  const onDay='2025-08-04';
  await field(region,'Compare due dates to').fill(onDay);
  await field(region,'Obligations per page').selectOption('10');
  await field(region,'Obligation type').selectOption('visit');
  const [overdue]=await Promise.all([read(q=>q.get('due')==='overdue'&&q.get('kind')==='visit'&&q.get('asOf')===onDay),
    field(region,'Due status').selectOption('overdue')]);
  const first=await overdue.json();assert.equal(first.items.length,10);assert.ok(first.nextCursor);
  assert.ok(first.items.every(r=>r.kind==='visit'&&r.sectionId===north.id&&r.dueStatus==='overdue'&&r.branchId===f.job.branchId));
  const [next]=await Promise.all([read(q=>Boolean(q.get('cursor'))),button(region,'Next maintenance page').click()]);
  const after=await next.json();assert.equal(after.items.length,1);assert.equal(after.items[0].sectionId,north.id);
  const [upcoming]=await Promise.all([read(q=>q.get('due')==='upcoming'&&q.get('kind')==='visit'),field(region,'Due status').selectOption('upcoming')]);
  const projected=(await upcoming.json()).items;assert.equal(projected.length,1);
  assert.deepEqual([projected[0].sectionId,projected[0].originalDueOn,projected[0].dueOn,projected[0].sourceEventId],
    [target.id,'2025-08-01','2025-08-05',moved.id]);
  const targetRow=rows.filter({hasText:target.name});await targetRow.waitFor();
  assert.equal(await rows.count(),1);assert.equal(await button(region,'Previous maintenance page').isEnabled(),false);
  await detail(region,targetRow,moved,confirm,'Back to maintenance visits');
  await rows.filter({hasText:target.name}).waitFor();
  assert.equal(await field(region,'Due status').inputValue(),'upcoming');assert.equal(await field(region,'Compare due dates to').inputValue(),onDay);
  const [followups]=await Promise.all([read(q=>q.get('kind')==='followup'&&q.get('due')==='upcoming'),field(region,'Obligation type').selectOption('followup')]);
  assert.deepEqual((await followups.json()).items.map(x=>x.sourceEventId),[follow.id]);
  await detail(region,rows.filter({hasText:missed.name}),follow,followText,'Back to maintenance visits');
  await target.save('P7ED',{decidedOn:'2025-08-06',outcome:'No access'});
  const [empty]=await Promise.all([read(q=>q.get('kind')==='visit'&&q.get('due')==='upcoming'),field(region,'Obligation type').selectOption('visit')]);
  assert.deepEqual((await empty.json()).items,[]);
  await page.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).some(b=>b.textContent==='Open source entry'));
  assert.equal(await region.getByText('Restricted annex',{exact:true}).count(),0);
});
console.log('P7EK read-only Chromium verified a second dispatch page, revised visit dates and exact source, isolated follow-up, and removal after a missed-visit disposition.');
