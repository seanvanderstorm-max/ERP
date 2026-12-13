import assert from 'node:assert/strict';

// Runs inside the signed-in loopback-only browser fixture after a travel cost has been saved.
export async function verifyServiceSaveRecovery(page,s,f){
  const before=(await s.get('/history')).json().items.length;
  let ticket=s.ticket;
  async function labor(technician){
    const response=await f.post('/'+ticket.id+'/observations/labor_time',{expectedRevision:ticket.revision,expectedSha256:ticket.latestSha256,
      values:{technician,workedOn:'2025-05-02',startTime:'08:00',endTime:'08:30',work:'Inspect flashing'}});
    assert.equal(response.statusCode,201,response.body);
    ticket=response.json().ticket;return response.json().event.id;
  }
  const laborId=await labor('Technician One');
  const summary=page.locator('summary').filter({hasText:'Service billing'});
  await summary.click();await summary.click();
  async function fill(){
    await page.getByLabel('Billing action',{exact:true}).selectOption('labor_cost');
    await page.getByLabel('Technician time entry',{exact:true}).selectOption(laborId);
    await page.getByLabel('Hourly labor cost',{exact:true}).fill('42.01');
    await page.getByLabel('Hourly cost source',{exact:true}).fill('Recovery exercise rate');
  }
  await fill();
  await labor('Technician Two');
  const path=s.base+'/observations/labor_cost';
  const savedResponse=r=>r.request().method()==='POST'&&new URL(r.url()).pathname===path;
  const save=()=>page.getByRole('button',{name:'Save billing entry',exact:true}).click();
  const [conflict]=await Promise.all([page.waitForResponse(savedResponse),save()]);
  assert.equal(conflict.status(),409);
  await page.getByText(/Review the refreshed field and billing histories/).waitFor();
  assert.equal((await s.get('/history')).json().items.length,before);
  await fill();
  let initialKey;
  await page.route('**'+path,async route=>{
    initialKey=route.request().headers()['idempotency-key'];assert.ok(initialKey);
    const accepted=await route.fetch();assert.equal(accepted.status(),201);
    await route.abort('failed');
  },{times:1});
  await save();
  const recover=page.getByRole('button',{name:'Confirm pending billing entry',exact:true});
  await recover.waitFor();
  // Reopening the billing drawer must recover the same scoped command.
  await summary.click();await summary.click();await recover.waitFor();
  const [replay]=await Promise.all([page.waitForResponse(savedResponse),recover.click()]);
  assert.equal(replay.status(),200);
  assert.equal(replay.request().headers()['idempotency-key'],initialKey);
  const receipt=await replay.json();assert.equal(receipt.replayed,true);assert.equal(receipt.event.amountCents,'2101');
  await page.getByText('Billing entry saved.',{exact:true}).waitFor();
  const history=(await s.get('/history')).json().items;assert.equal(history.length,before+1);assert.equal(history[0].id,receipt.event.id);
  console.log('Browser recovered a real two-history conflict and a lost accepted response with one labor cost.');
}
