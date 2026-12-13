import assert from 'node:assert/strict';

export async function verifyRetainageRelease({preparer,reviewer,ordinary,origin,contractId,scheduledCents,midJob=false}){
  const path='/v1/contracts/'+contractId+'/commercial-progress';
  const dollars=value=>String(value/100n)+'.'+String(value%100n).padStart(2,'0');
  async function open(page){
    const schedule=page.getByRole('region',{name:'Commercial schedule of values'});
    await schedule.getByRole('button',{name:'Refresh schedule',exact:true}).click();
    const region=schedule.getByRole('region',{name:'Commercial progress applications'});
    await region.getByRole('button',{name:'Open progress applications',exact:true}).click();
    return region;
  }
  const form=await open(preparer),check=await open(reviewer);
  async function save(page,area,button){
    const [response]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===path&&r.request().method()==='POST'),
      area.getByRole('button',{name:button,exact:true}).click()]);
    assert.ok(response.ok(),await response.text());return (await response.json()).event;
  }
  async function decide(choice,reference){
    await form.getByLabel('Submission notes').fill('Checked the declared amount against supporting records.');
    await save(preparer,form,'Submit application for review');
    await check.getByRole('button',{name:'Refresh applications',exact:true}).click();
    if(reference)await check.getByText(reference,{exact:false}).first().waitFor();
    await check.getByLabel('Review decision').selectOption(choice);
    await check.getByLabel('Review notes').fill(choice==='return'?'Replace the unsigned reference.':'Checked the signed approval.');
    const event=await save(reviewer,check,'Save application decision');
    await form.getByRole('button',{name:'Refresh applications',exact:true}).click();
    return event;
  }
  const release=form.getByRole('group',{name:'Prepare retainage release',exact:true});
  await form.getByLabel('Application through date').fill('2026-11-18');
  await form.getByLabel('Track retainage on this application').check();
  await form.getByLabel('Installed work retainage (%)',{exact:true}).fill('10');
  await form.getByLabel('Stored materials retainage (%)',{exact:true}).fill('5');
  if(midJob){
    await form.getByLabel('Current work for ROOF (USD)').fill('200.00');
    await form.getByLabel('New stored materials for ROOF (USD)').fill('400.00');
    await form.getByLabel('Material evidence for ROOF').fill('Warehouse receipt 42');
    await form.getByLabel('Storage location for ROOF').fill('Covered storage A');
  }else{
    await form.getByLabel('Current work for ROOF (USD)').fill(dollars(scheduledCents-1n));
    await form.getByLabel('Current work for CLEAN (USD)').fill('0.01');
  }
  await form.getByLabel('Preparation notes').fill(midJob?'First work and delivery.':'All installed work and cleanup completed.');
  await save(preparer,form,'Save application draft');const complete=await decide('accept');
  const held=BigInt(complete.retainage.totalHeldCents);
  assert.equal(held,midJob?4000n:(scheduledCents+5n)/10n);assert.ok(held>125n);
  async function enterRelease(day,amount,reference){
    await release.getByLabel('Release through date').fill('2026-11-'+day);
    await release.getByLabel('Release amount (USD)').fill(dollars(amount));
    await release.getByLabel('Release condition met').fill('Final walkthrough approved');
    await release.getByLabel('Authorization reference').fill(reference);
    await release.getByLabel('Preparation notes').fill('Owner-authorized release of retainage.');
  }
  const button=release.getByRole('button',{name:'Save release draft',exact:true});
  if(midJob){
    async function selectMode(name){await form.getByRole('radio',{name,exact:true}).check();}
    await selectMode('Retainage release');
    await enterRelease('19',held,'Approved first roof section');assert.equal(await button.isEnabled(),false);
    await enterRelease('19',2500n,'Owner milestone approval 12');
    await selectMode('Work and stored materials');
    assert.equal(await form.getByLabel('Application through date').inputValue(),'');assert.equal(await form.getByLabel('Preparation notes').inputValue(),'');
    await selectMode('Retainage release');
    assert.equal(await release.getByLabel('Release through date').inputValue(),'2026-11-19');
    assert.equal(await release.getByLabel('Preparation notes').inputValue(),'Owner-authorized release of retainage.');
    await save(preparer,release,'Save release draft');const released=await decide('accept','Owner milestone approval 12');
    assert.equal(released.retainage.totalHeldCents,'1500');assert.equal(released.totals.toDateCents,'60000');assert.equal(released.totals.currentCents,'0');
    await selectMode('Work and stored materials');
    await form.getByLabel('Application through date').fill('2026-11-20');
    await form.getByLabel('Current work for ROOF (USD)').fill('500.00');
    await form.getByLabel('Installed from storage for ROOF (USD)').fill('400.00');
    await form.getByLabel('Installation reference for ROOF').fill('Install ticket 44');
    await form.getByLabel('Preparation notes').fill('Install stored delivery and add $100 in work.');
    await save(preparer,form,'Save application draft');const subsequent=await decide('accept');
    assert.deepEqual([subsequent.totals.toDateCents,subsequent.totals.currentCents,subsequent.totals.storedCents,subsequent.retainage.totalHeldCents,subsequent.retainage.changeHeldCents,subsequent.retainage.currentNetCents,subsequent.retainage.netToDateCents],['70000','10000','0','4500','3000','7000','65500']);
    await form.getByRole('button',{name:'View application history',exact:true}).click();
    await form.getByRole('list',{name:'Progress application history'}).waitFor();
    assert.equal((await ordinary.request.get(origin+path)).status(),403);
    console.log('Signed-in active job released $25 of a $40 hold on $600 earned. Subsequent $400 installation plus $100 new work left $45 held and added $70 net; cumulative net $655.');
    return;
  }
  await enterRelease('19',held+1n,'');assert.equal(await button.isEnabled(),false);
  await release.getByLabel('Release amount (USD)').fill('1.25');assert.equal(await button.isEnabled(),false);
  await release.getByLabel('Authorization reference').fill('RC-11 unsigned');await save(preparer,release,'Save release draft');
  await decide('return','RC-11 unsigned');
  const effective=async()=>(await (await preparer.request.get(origin+path)).json()).effective;
  assert.equal((await effective()).sha256,complete.sha256);
  await enterRelease('19',125n,'RC-12 signed');await save(preparer,release,'Save release draft');
  const partial=await decide('accept','RC-12 signed');
  assert.equal(partial.retainage.totalHeldCents,String(held-125n));assert.equal(partial.retainage.currentNetCents,'125');
  await enterRelease('20',held-125n,'RC-13 final');await save(preparer,release,'Save release draft');
  const final=await decide('accept','RC-13 final');
  assert.equal(final.totals.currentCents,'0');assert.equal(final.retainage.totalHeldCents,'0');
  assert.equal(final.retainage.currentNetCents,String(held-125n));assert.equal(final.retainage.netToDateCents,String(scheduledCents));
  await form.getByRole('button',{name:'View application history',exact:true}).click();
  await form.getByRole('list',{name:'Progress application history'}).waitFor();
  assert.equal(await release.count(),0);assert.equal((await ordinary.request.get(origin+path)).status(),403);
  console.log('Signed-in preparer and reviewer returned a release, accepted $1.25, then released the remaining $'+dollars(held-125n)+'. Gross stayed $'+dollars(scheduledCents)+' and held balance reached zero.');
}
