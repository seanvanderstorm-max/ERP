import assert from 'node:assert/strict';

/** Simulate a committed response lost to the browser. All writes go through the local synthetic company's normal routes. */
export async function checkTicketRecovery(page,f,initial,form,baseValues){
  const suffix='/'+initial.id,button=name=>page.getByRole('button',{name,exact:true}),label=name=>page.getByLabel(name,{exact:true});
  let head=initial;
  async function record(kind,values){
    const response=await f.post(suffix+'/observations/'+kind,{expectedRevision:head.revision,expectedSha256:head.latestSha256,values});
    assert.equal(response.statusCode,201,response.body);
    const saved=response.json();head=saved.ticket;return saved.event;
  }
  const appointment=await record('appointment',{visitOn:'2025-06-01',window:'Morning',contact:'Scheduler',instructions:'Return to the rear dormer'});
  for(let i=1;i<=25;i++)await record('callback',{contact:'Coordinator',outcome:'Reached customer',calledOn:'2025-05-01',note:'Synthetic service update '+i});
  const triage={category:'Repair',priority:'Routine',assessment:'Covering is holding',reviewedOn:'2025-05-01'};
  await record('triage',triage);
  await button('Back to service tickets').click();await button('Open ticket').click();
  await page.getByText(/Current priority · routine/i).waitFor();
  await label('Ticket action').selectOption('rebook');
  const reason='Preserve this draft while loading earlier bookings.';
  await label('Reason for rebooking').fill(reason);
  assert.equal(await label('Prior appointment').locator('option[value="'+appointment.id+'"]').count(),0);
  await button('Load earlier reference choices').click();
  await label('Prior appointment').selectOption(appointment.id);
  assert.equal(await page.getByRole('textbox',{name:/^Reason for rebooking/}).inputValue(),reason);
  await button('Cancel').click();
  await label('Ticket action').selectOption('temporary');
  const values={...baseValues,location:'West dormer temporary cover',note:'Confirm this save once after a lost response.'};
  for(const field of form.fields){
    if(values[field.key]===undefined)continue;
    if(field.type==='choice')await label(field.label).selectOption(String(values[field.key]));
    else await label(field.label).fill(String(values[field.key]));
  }
  const path=f.path+suffix+'/observations/temporary',url=new URL(path,page.url()).href;
  let committed,originalKey;
  await page.route(url,async route=>{
    originalKey=await route.request().headerValue('idempotency-key');
    const result=await route.fetch();
    assert.equal(result.status(),201,await result.text());
    committed=await result.json();
    await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'TEMPORARY_FAILURE',message:'Response interrupted after commit.'})});
  },{times:1});
  await button('Record action').click();await button('Retry ticket save').waitFor();
  assert.ok(originalKey);assert.deepEqual(committed.event.values,values);head=committed.ticket;
  await record('triage',{...triage,priority:'Urgent',assessment:'Escalated after another rainstorm'});
  // Exercise ordinary worker navigation without a full reload or persisted browser storage.
  await button('Back to service tickets').click();
  await button('Recover pending save').click();
  const [response,request]=await Promise.all([
    page.waitForResponse(r=>r.url()===url&&r.request().method()==='POST'),
    page.waitForRequest(r=>r.url()===url&&r.method()==='POST'),
    button('Retry ticket save').click(),
  ]);
  assert.equal(await request.headerValue('idempotency-key'),originalKey);assert.equal(response.status(),200,await response.text());
  const replay=await response.json();assert.equal(replay.replayed,true);assert.deepEqual(replay.event,committed.event);
  await page.getByText(/Current priority · urgent/i).waitFor();
  const contents=await f.get(suffix+'/history?limit=100');assert.equal(contents.statusCode,200);
  const matches=contents.json().items.filter(e=>e.kind==='temporary'&&e.values.note===values.note);
  assert.deepEqual(matches,[committed.event]);assert.equal(contents.json().items[0].sha256,head.latestSha256);
  console.log('A dispatcher loaded a booking beyond 25 events without losing draft wording. A lost response after commit survived navigation and a later triage; retry kept the original key and saved the temporary protection once.');
}
