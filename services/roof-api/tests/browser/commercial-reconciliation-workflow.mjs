import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

export async function verifyRevisedSchedule({writer,reviewer,ordinary,signIn,open,origin,contractId,scheduledCents}){
  const root='/v1/contracts/'+contractId+'/commercial-',schedule=root+'schedule',progress=root+'progress',reconciliation=root+'reconciliation';
  const read=async(page,path)=>{
    const r=await page.request.get(origin+path);assert.equal(r.status(),200);return r.json();
  };
  async function saveSchedule(page,action,extra={}){
    const s=await read(page,schedule),session=await read(page,'/auth/session');
    const res=await page.request.post(origin+schedule,{headers:{origin,'idempotency-key':randomUUID(),'x-csrf-token':session.csrfToken},data:{
      action,expectedRevision:s.revision,expectedSha256:s.latest.sha256,basisSha256:s.basisSha256,notes:'Review revised installation scope',...extra}});
    assert.ok(res.ok(),await res.text());
  }
  await saveSchedule(writer,'prepare',{throughDate:'2026-11-17',contractAmountBasis:'net_sales',lines:[
    {key:'LAB',description:'Installation labor',scheduledCents:'10'},
    {key:'FIN',description:'Finishing work',scheduledCents:String(scheduledCents-10n)}]});
  await saveSchedule(writer,'submit');await saveSchedule(reviewer,'accept');
  const held=await read(writer,progress);assert.equal(held.canPrepare,false);
  async function openReconciliation(subject){
    const page=await signIn(subject);await open(page);
    const prog=page.getByRole('region',{name:'Commercial progress applications'});
    await prog.getByRole('button',{name:'Open progress applications'}).click();
    const recon=prog.getByRole('region',{name:'Reconcile previously accepted work'});
    await recon.getByRole('button',{name:'Open reconciliation'}).click();
    return {page,prog,recon};
  }
  async function clickCommand(actor,region,path,label){
    const [r]=await Promise.all([actor.waitForResponse(res=>new URL(res.url()).pathname===path&&res.request().method()==='POST'),region.getByRole('button',{name:label,exact:true}).click()]);
    assert.ok(r.ok(),await r.text());
  }
  const a=await openReconciliation('test-user-a');
  async function allocation(code,i,destination,amount){
    await a.recon.getByLabel('Destination for '+code+' allocation '+i).selectOption(destination);
    await a.recon.getByLabel('Amount for '+code+' allocation '+i+' (USD)',{exact:true}).fill(amount);
  }
  await allocation('ROOF',1,'LAB','0.06');
  await a.recon.getByRole('button',{name:'Add destination for ROOF',exact:true}).click();
  await allocation('ROOF',2,'FIN','0.08');await allocation('CLEAN',1,'LAB','0.01');
  await a.recon.getByLabel('Preparation notes').fill('Split installed roof scope and merge cleanup into labor.');
  assert.equal(await a.recon.getByRole('button',{name:'Save reconciliation draft'}).isEnabled(),false);
  await allocation('ROOF',2,'FIN','0.09');
  await clickCommand(a.page,a.recon,reconciliation,'Save reconciliation draft');
  await a.recon.getByLabel('Submission notes').fill('Verified every cent of accepted work.');
  await clickCommand(a.page,a.recon,reconciliation,'Submit reconciliation for review');
  const b=await openReconciliation('test-reviewer');
  await b.recon.getByLabel('Review decision').selectOption('accept');
  await b.recon.getByLabel('Review notes').fill('Checked both original lines against the new schedule.');
  await clickCommand(b.page,b.recon,reconciliation,'Save reconciliation decision');
  const state=await read(a.page,progress);
  assert.equal(state.revision,held.revision);assert.equal(state.effective.sha256,held.effective.sha256);
  assert.deepEqual(state.lines.map(l=>[l.key,l.previousCents]),[['LAB','7'],['FIN','9']]);
  assert.equal(state.canPrepare,true);
  const pageErrors=[];a.page.on('pageerror',e=>pageErrors.push(e.message));
  const calls=[];a.page.on('response',r=>calls.push([new URL(r.url()).pathname,r.status()]));
  const [refreshed]=await Promise.all([a.page.waitForResponse(r=>new URL(r.url()).pathname===progress&&r.request().method()==='GET'),a.prog.getByRole('button',{name:'Refresh applications',exact:true}).click()])
    .catch(async e=>{throw Error(JSON.stringify({calls,errors:pageErrors,panel:(await a.prog.allTextContents()).join(' ').slice(0,1600),body:(await a.page.locator('body').innerText()).slice(-600)}),{cause:e});});
  assert.equal(refreshed.status(),200);
  try{await a.prog.getByLabel('Application through date').fill('2026-11-18');}
  catch(e){throw Error('New application did not open. '+JSON.stringify({errors:pageErrors,panel:(await a.prog.allTextContents()).join(' ').slice(0,1500)}),{cause:e});}
  await a.prog.getByLabel('Current work for LAB (USD)').fill('0.01');
  await a.prog.getByLabel('Preparation notes',{exact:true}).first().fill('One cent of new work after the reconciliation.');
  await clickCommand(a.page,a.prog,progress,'Save application draft');
  const next=await read(a.page,progress);
  assert.equal(next.latest.applicationNumber,3);
  assert.deepEqual([next.latest.totals.previousCents,next.latest.totals.currentCents,next.latest.totals.toDateCents],['16','1','17']);
  assert.equal((await ordinary.request.get(origin+reconciliation+'/history')).status(),403);
  console.log('Signed-in browser verified a corrected one-cent shortfall, explicit split and merge, independent acceptance, preserved progress history and third application with mapped balances.');
}
