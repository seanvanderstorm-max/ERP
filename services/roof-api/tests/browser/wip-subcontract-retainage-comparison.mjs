import assert from 'node:assert/strict';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {navigateToCollectionJob} from './collection-dispute-fixture.mjs';
import {assembleCostInventory} from './wip-classification-fixture.mjs';
import {externalProof} from './wip-billing-fixture.mjs';
import {locateStaffCutoff} from './wip-measurement-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifySubcontractRetainageComparison(page,fixture){
  const vendor='Trinity sheet metal',holdRef='AP-200',releaseRef='PAY-750',system='Accounts payable',account='Texas operating company';
  const inventory=await assembleCostInventory(page,fixture,[{ref:holdRef,vendor,system,account,category:'subcontract',amount:'20000.00',
    description:'Subcontractor earned $20,000, with $2,000 held for final inspection.'}]);
  const {cutoff}=inventory.setup.assignment,path='/v1/jobs/'+fixture.job.id+'/wip-workpaper';
  const reportPath=path+'/subcontract-retainage/'+cutoff,sourcePath=path+'/subcontract-retainage-sources';
  const region=panel=>panel.getByRole('region',{name:'Subcontract retainage comparison',exact:true});
  const area=region(inventory.setup.panel);
  await button(area,'Open subcontract retainage comparison').click();await button(area,'Open subcontract retainage sources').click();
  async function record(kind,ref,amount){
    await button(area,'Record subcontract retainage source').click();
    const save=button(area,'Save subcontract retainage source'),form=save.locator('xpath=ancestor::form[1]');
    await form.getByLabel('Subcontract source type',{exact:true}).selectOption(kind);
    for(const [label,value] of [['Payable source system',system],['Payable account reference',account],['Subcontract vendor',vendor],
      ['Subcontract agreement reference','SC-72'],['Payable document key','Texas ledger '+ref],['Payable document reference',ref],
      ['Payable line reference','1'],['Payable source date',cutoff],['Held or released amount',amount],
      ['Payable source description',kind==='hold'?'Hold ten percent of the earned payable.':'Release $750 from the existing hold after inspection.']])
      await form.getByLabel(label,{exact:true}).fill(value);
    if(kind==='hold'){
      await form.getByLabel('Gross payable amount',{exact:true}).fill('20000.00');
      const proof=inventory.items[0].event.data.evidence;
      await form.getByLabel('External evidence reference',{exact:true}).fill(proof.reference);
      await form.getByLabel('Evidence SHA-256',{exact:true}).fill(proof.sha256);
    }else{
      await button(form,'Select original subcontract hold').click();
      await button(form,'Use subcontract hold '+holdRef+' · 1').click();
      await externalProof(form,'Subcontract payment release PAY-750 applies $750 to existing hold AP-200.');
    }
    const {event}=await savedCommand(page,sourcePath,()=>save.click());await save.waitFor({state:'detached'});
    let verified;
    await withClaimReviewer(page,fixture,async staff=>{
      const review=region(await locateStaffCutoff(staff,cutoff));await button(review,'Open subcontract retainage comparison').click();
      await button(review,'Open subcontract retainage sources').click();await button(review,'Open subcontract source '+ref+' · 1').click();
      await review.getByRole('textbox',{name:'Subcontract source review reason',exact:true}).fill('Verified source '+ref+' and its link to the original subcontract.');
      verified=(await savedCommand(staff,sourcePath+'/'+event.sourceId,()=>button(review,'Verify subcontract source').click())).event;
    },'payable-review-'+kind,navigateToCollectionJob);
    assert.notEqual(event.actor,verified.actor);return verified;
  }
  const hold=await record('hold',holdRef,'2000.00');
  const release=await record('release',releaseRef,'750.00');
  const {totals:t}=await readOnClick(page,reportPath,button(area,'Refresh subcontract retainage comparison'));
  assert.deepEqual([t.grossPayableCents,t.heldCents,t.releasedCents,t.remainingHeldCents,t.incrementalCostCents],['2000000','200000','75000','125000','0']);
  const sources=await readOnClick(page,reportPath+'/sources',button(area,'Browse subcontract retainage lines'));
  const settled=sources.items.find(g=>g.source?.sha256===release.sha256);
  assert.equal(settled.source.original.sha256,hold.sha256);
  const detail=await readOnClick(page,sourcePath+'/'+release.sourceId+'/revisions/'+release.revision,button(area,'Open payable evidence '+releaseRef+' · 1'));
  assert.equal(detail.event.sha256,release.sha256);
  const openedRelease=area.getByRole('article',{name:'Payable evidence edition '+release.revision,exact:true}).filter({hasText:release.sha256});
  const original=await readOnClick(page,sourcePath+'/'+hold.sourceId+'/revisions/'+hold.revision,button(openedRelease,'Open original subcontract hold'));
  assert.equal(original.event.data.evidence.sha256,inventory.items[0].event.data.evidence.sha256);
  const proof=await readOnClick(page,inventory.inv.path+'/revisions/'+inventory.inv.event.revision,button(inventory.inv.area,'Open cost inventory edition'));
  assert.equal(proof.event.sha256,inventory.inv.event.sha256);assert.equal(proof.event.totalCents,'2000000');
  const browse=button(inventory.inv.area,'Browse available cost sources').or(button(inventory.inv.area,'Refresh available cost sources'));
  const candidates=await readOnClick(page,inventory.inv.path+'/candidates',browse);
  assert.equal(candidates.items.length,1);assert.equal(candidates.items[0].source.amountCents,'2000000');
  console.log('P7KM signed-in Chromium traced a $2,000 hold on a $20,000 subcontract payable and a $750 release to the original verified sources. The remaining hold was $1,250. The job cost register still contained the single $20,000 payable, with no cost added by the release.');
}
