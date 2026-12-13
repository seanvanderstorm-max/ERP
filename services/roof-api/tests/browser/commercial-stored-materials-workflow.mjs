import assert from 'node:assert/strict';

export async function verifyStoredMaterials({preparer,reviewer,ordinary,origin,contractId}){
  const path='/v1/contracts/'+contractId+'/commercial-progress';
  async function openProgress(page){
    const schedule=page.getByRole('region',{name:'Commercial schedule of values'});
    await schedule.getByRole('button',{name:'Refresh schedule',exact:true}).click();
    const region=schedule.getByRole('region',{name:'Commercial progress applications'});
    await region.getByRole('button',{name:'Open progress applications',exact:true}).click();
    return region;
  }
  const entry=await openProgress(preparer),review=await openProgress(reviewer);
  async function save(page,region,button,endpoint=path){
    const [res]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===endpoint&&r.request().method()==='POST'),
      region.getByRole('button',{name:button,exact:true}).click()]);
    assert.ok(res.ok(),await res.text());return (await res.json()).event;
  }
  async function reviewDraft(){
    await entry.getByLabel('Submission notes').fill('Checked period quantities and supporting records');
    await save(preparer,entry,'Submit application for review');
    await review.getByRole('button',{name:'Refresh applications',exact:true}).click();
    await review.getByLabel('Review decision').selectOption('accept');
    await review.getByLabel('Review notes').fill('Verified storage and installation references');
    const accepted=await save(reviewer,review,'Save application decision');
    await entry.getByRole('button',{name:'Refresh applications',exact:true}).click();
    return accepted;
  }
  const withRetainage=process.argv.includes('--retainage');
  const adoptLater=withRetainage&&process.argv.includes('--adopt-after-delivery');
  async function enableRetainage(){
    await entry.getByLabel('Track retainage on this application').check();
    await entry.getByLabel('Installed work retainage (%)',{exact:true}).fill('10');
    await entry.getByLabel('Stored materials retainage (%)',{exact:true}).fill('5');
  }
  await entry.getByLabel('Application through date').fill('2026-11-17');
  if(withRetainage&&!adoptLater)await enableRetainage();
  await entry.getByLabel('New stored materials for ROOF (USD)').fill('300.00');
  await entry.getByLabel('Preparation notes').fill('Membrane rolls delivered to the site.');
  assert.equal(await entry.getByRole('button',{name:'Save application draft',exact:true}).isEnabled(),false);
  await entry.getByLabel('Material evidence for ROOF').fill('Delivery receipt 614');
  await entry.getByLabel('Storage location for ROOF').fill('Site trailer');
  await save(preparer,entry,'Save application draft');
  const received=await reviewDraft();
  assert.equal(received.totals.storedCents,'30000');assert.equal(received.totals.toDateCents,'30000');
  if(withRetainage&&!adoptLater){
    assert.deepEqual([received.retainage.installedHeldCents,received.retainage.storedHeldCents,received.retainage.currentNetCents],['0','1500','28500']);
    await review.getByRole('table',{name:'Retainage on this application'}).first().waitFor();
  }
  const revising=process.argv.includes('--stored-revision');
  if(revising){
    const schedulePath='/v1/contracts/'+contractId+'/commercial-schedule';
    const reconPath='/v1/contracts/'+contractId+'/commercial-reconciliation';
    const schedule=preparer.getByRole('region',{name:'Commercial schedule of values'}),reviewSchedule=reviewer.getByRole('region',{name:'Commercial schedule of values'});
    const draft=schedule.getByRole('group',{name:'Prepare a schedule revision',exact:true});
    const initial=(await (await preparer.request.get(origin+schedulePath)).json()).effective;
    const remaining=BigInt(initial.scheduledTotalCents)-12500n;
    await draft.getByLabel('Line code').nth(0).fill('WEST');await draft.getByLabel('Line code').nth(1).fill('EAST');
    await draft.getByLabel('Work description').nth(0).fill('West wing');await draft.getByLabel('Work description').nth(1).fill('East wing');
    await draft.getByLabel('Scheduled amount (USD)').nth(0).fill('125.00');
    await draft.getByLabel('Scheduled amount (USD)').nth(1).fill(String(remaining/100n)+'.'+String(remaining%100n).padStart(2,'0'));
    await draft.getByLabel('Preparation notes').fill('Divide the scope by building wing.');
    await save(preparer,schedule,'Save schedule draft',schedulePath);
    const submit=schedule.getByRole('group',{name:'Submit this draft',exact:true});
    await submit.getByLabel('Submission notes').fill('Both wings sum to the same contract price.');
    await save(preparer,submit,'Submit for review',schedulePath);
    await reviewSchedule.getByRole('button',{name:'Refresh schedule',exact:true}).click();
    const decision=reviewSchedule.getByRole('group',{name:'Independent review',exact:true});
    await decision.getByLabel('Review decision').selectOption('accept');await decision.getByLabel('Review notes').fill('Approved the revised schedule with open storage.');
    await save(reviewer,decision,'Save review decision',schedulePath);
    await openProgress(preparer);await openProgress(reviewer);
    const mapping=entry.getByRole('region',{name:'Reconcile previously accepted work'}),check=review.getByRole('region',{name:'Reconcile previously accepted work'});
    await mapping.getByRole('button',{name:'Open reconciliation'}).click();
    await mapping.getByLabel('Destination for ROOF allocation 1').selectOption('WEST');
    await mapping.getByLabel('Stored amount for ROOF allocation 1 (USD)',{exact:true}).fill('100.00');
    await mapping.getByRole('button',{name:'Add destination for ROOF'}).click();
    await mapping.getByLabel('Destination for ROOF allocation 2').selectOption('EAST');
    const storage=mapping.getByLabel('Stored amount for ROOF allocation 2 (USD)',{exact:true});
    await storage.fill('199.99');
    await mapping.getByLabel('Preparation notes').fill('Keep the delivered membrane in storage at both wings.');
    assert.equal(await mapping.getByRole('button',{name:'Save reconciliation draft'}).isEnabled(),false);
    await storage.fill('200.00');
    await save(preparer,mapping,'Save reconciliation draft',reconPath);
    await mapping.getByLabel('Submission notes').fill('Receipt and storage location checked.');
    await save(preparer,mapping,'Submit reconciliation for review',reconPath);
    await check.getByRole('button',{name:'Open reconciliation'}).click();
    await check.getByLabel('Review decision').selectOption('accept');await check.getByLabel('Review notes').fill('Both balances match the material receipt.');
    await save(reviewer,check,'Save reconciliation decision',reconPath);
    await entry.getByRole('button',{name:'Refresh applications',exact:true}).click();
    const opened=await (await reviewer.request.get(origin+path)).json();
    assert.deepEqual(opened.lines.map(l=>[l.key,l.previousInstalledCents,l.previousStoredCents]),[['WEST','0','10000'],['EAST','0','20000']]);
    assert.equal(opened.effective.sha256,received.sha256);
  }
  const editing=entry.getByRole('group',{name:'Prepare installed work',exact:true});
  await entry.getByLabel('Application through date').fill('2026-11-18');
  const installations=revising?[['WEST','100.00','125.00'],['EAST','200.00','200.00']]:[['ROOF','300.00','325.00']];
  for(const [key,storage,installed] of installations){
    await entry.getByLabel('Installed from storage for '+key+' (USD)').fill(storage);
    await entry.getByLabel('Installation reference for '+key).fill('Foreman ticket 77');
    await entry.getByLabel('Current work for '+key+' (USD)').fill(installed);
  }
  await editing.getByLabel('Preparation notes').fill('Installed all stored membrane plus $25 of new work.');
  if(adoptLater){
    assert.equal(received.retainage,undefined);
    await enableRetainage();
    assert.equal(await entry.getByRole('button',{name:'Save application draft'}).isEnabled(),false);
    await entry.getByLabel('Apply these rates to previously accepted amounts').check();
    await editing.getByText('Net this period −$7.50',{exact:true}).waitFor();
  }
  const proposal=await save(preparer,entry,'Save application draft');
  assert.equal(proposal.totals.newWorkCents,'2500');assert.equal(proposal.totals.currentCents,'2500');
  const finished=await reviewDraft();
  assert.deepEqual([finished.totals.previousStoredCents,finished.totals.storedInstalledCents,finished.totals.storedCents,
    finished.totals.installedCents,finished.totals.toDateCents],['30000','30000','0','32500','32500']);
  assert.equal(finished.lines.find(l=>l.key===installations[0][0]).installationReference,'Foreman ticket 77');
  if(withRetainage){
    const r=finished.retainage;
    assert.deepEqual([r.installedBps,r.storedBps,r.acknowledgedPriorBalance,r.previousStoredHeldCents,r.installedHeldCents,r.storedHeldCents,
      r.totalHeldCents,r.changeHeldCents,r.currentNetCents,r.netToDateCents],
    [1000,500,adoptLater,adoptLater?'0':'1500','3250','0','3250',adoptLater?'3250':'1750',adoptLater?'-750':'750','29250']);
    const reported=review.getByRole('table',{name:'Retainage on this application'}).first();
    await reported.getByText('$32.50',{exact:true}).first().waitFor();
    console.log(adoptLater?'Signed-in preparer acknowledged the hold on previously untracked work. The reviewer approved the $32.50 first hold and −$7.50 period net.':
      'Signed-in reviewer verified $15 held on $300 stored, then $32.50 held on $325 installed. The installation period applied $25 gross and $7.50 net with $17.50 additional retainage.');
  }
  assert.equal((await ordinary.request.get(origin+path+'/history')).status(),403);
  console.log('Signed-in Chrome verified delivery evidence, two-person approval and $300 stored subsequently installed within $325 of total work: $25 newly applied, $0 still stored.');
  if(revising)console.log('The approved schedule and reviewed allocation split $300 outstanding storage into $100 west and $200 east before installation.');
}
