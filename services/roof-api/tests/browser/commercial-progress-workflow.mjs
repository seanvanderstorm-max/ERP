import assert from 'node:assert/strict';

export async function verifyCommercialProgress({signIn,open,ordinary,origin,contractId,scheduledCents,preparer,scheduleReviewer}){
  const route='/v1/contracts/'+contractId+'/commercial-progress';
  if(process.argv.includes('--reconcile')){
    // Seed the preceding two accepted periods through their API. Their full
    // browser scenario runs separately with --progress.
    const tokens=new Map();
    for(const page of [preparer,scheduleReviewer])tokens.set(page,(await (await page.request.get(origin+'/auth/session')).json()).csrfToken);
    async function command(page,action,extra={}){
      const state=await (await page.request.get(origin+route)).json();
      const result=await page.request.post(origin+route,{headers:{origin,'x-csrf-token':tokens.get(page),'idempotency-key':crypto.randomUUID()},data:{
        action,expectedRevision:state.revision,expectedSha256:state.latest?.sha256??null,basisSha256:state.basisSha256,notes:'Checked installed scope',...extra}});
      assert.ok(result.ok(),await result.text());
    }
    for(const [throughDate,roof,clean] of [['2026-10-31','10','0'],['2026-11-17','5','1']]){
      await command(preparer,'prepare',{throughDate,lines:[{key:'ROOF',currentCents:roof},{key:'CLEAN',currentCents:clean}]});
      await command(preparer,'submit');await command(scheduleReviewer,'accept');
    }
    const {verifyRevisedSchedule}=await import('./commercial-reconciliation-workflow.mjs');
    return verifyRevisedSchedule({writer:preparer,reviewer:scheduleReviewer,ordinary,signIn,open,origin,contractId,scheduledCents});
  }
  const writer=await signIn('test-user-a'),reviewer=await signIn('test-reviewer');
  async function panel(page){
    await open(page);
    const region=page.getByRole('region',{name:'Commercial progress applications'});
    await region.getByRole('button',{name:'Open progress applications'}).click();
    return region;
  }
  const draft=await panel(writer),review=await panel(reviewer);
  async function command(page,region,name){
    const [response]=await Promise.all([
      page.waitForResponse(r=>new URL(r.url()).pathname===route&&r.request().method()==='POST'),
      region.getByRole('button',{name,exact:true}).click()
    ]);
    assert.ok(response.ok(),await response.text());
  }
  async function state(){
    const result=await writer.request.get(origin+route);
    assert.equal(result.status(),200);
    return result.json();
  }
  async function refresh(page,region){
    await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===route&&r.request().method()==='GET'),
      region.getByRole('button',{name:'Refresh applications'}).click()]);
  }
  async function submitPeriod(date,roof,cleanup){
    await draft.getByLabel('Application through date').fill(date);
    await draft.getByLabel('Current work for ROOF (USD)').fill(roof);
    await draft.getByLabel('Current work for CLEAN (USD)').fill(cleanup);
    await draft.getByLabel('Preparation notes').fill('Installed roofing work for '+date);
    await command(writer,draft,'Save application draft');
    await draft.getByLabel('Submission notes').fill('Checked work through '+date);
    await command(writer,draft,'Submit application for review');
    await refresh(reviewer,review);
    await review.getByLabel('Review decision').selectOption('accept');
    await review.getByLabel('Review notes').fill('Checked the installed work.');
    await command(reviewer,review,'Save application decision');
    await refresh(writer,draft);
  }
  await submitPeriod('2026-10-31','0.10','0.00');
  const first=await state();
  assert.equal(first.effective.totals.currentCents,'10');
  await submitPeriod('2026-11-17','0.05','0.01');
  const second=await state();
  assert.equal(second.effective.applicationNumber,2);
  assert.equal(second.effective.totals.previousCents,'10');
  assert.equal(second.effective.totals.currentCents,'6');
  assert.equal(second.effective.totals.toDateCents,'16');
  assert.equal(second.effective.totals.remainingCents,String(scheduledCents-16n));
  await review.getByRole('button',{name:'View application history'}).click();
  await review.getByText(/Revision 1\b/i).first().waitFor();
  assert.equal((await ordinary.request.get(origin+route)).status(),403);
  console.log('Signed-in progress workflow passed for two periods, independent decisions, exact installed-work carryforward, history and access isolation.');
}
