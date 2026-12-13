import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {afterToday} from './collection-promise-fixture.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {navigateToCollectionJob} from './collection-dispute-fixture.mjs';
import {factsPanel} from './wip-contract-fixture.mjs';
import {createWipAssignment} from './wip-assignment-fixture.mjs';
import {openAndSavePriceBridge,readOnClick} from './wip-bridge-fixture.mjs';
import {sampleSignedFile} from './sample-signed-file.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyObligationAcceptance(page,fixture){
  const day=afterToday(0),setup=await createWipAssignment(page,fixture,{separateFlashing:true,policyOptions:{method:'point_in_time_acceptance'}});
  const price=await openAndSavePriceBridge(page,fixture,setup),path='/v1/jobs/'+fixture.job.id+'/wip-workpaper/acceptances/'+day;
  const root=setup.panel.getByRole('region',{name:'Obligation acceptances',exact:true});
  const opening=await readOnClick(page,path,button(root,'Open obligation acceptances'));
  assert.equal(opening.items.length,2);assert.ok(opening.items.every(i=>i.status==='pending'));
  const roof=root.getByRole('article',{name:'Acceptance ROOF-SYSTEM',exact:true});
  const copy=await sampleSignedFile(page,fixture,'installation-acceptance','I, Avery Reed, accept the roofing system as described in the signed agreement. Flashing acceptance remains pending. Signed '+day+'.');
  await button(roof,'Record customer acceptance ROOF-SYSTEM').click();
  for(const [label,value] of [['Acceptance signer','Avery Reed'],['Customer acceptance date',day],['Acceptance source reference','Customer acceptance certificate C-34'],['Acceptance evidence reason','Customer signed for the completed roofing system only.']])
    await root.getByLabel(label,{exact:true}).fill(value);
  await root.getByRole('combobox',{name:'Acceptance evidence',exact:true}).selectOption('job_document');
  await root.getByRole('combobox',{name:'Signed job document',exact:true}).selectOption(copy.document.id);
  await root.getByRole('combobox',{name:'Signed document version',exact:true}).selectOption(copy.version.id);
  await root.getByRole('checkbox',{name:'Allocate signed price',exact:true}).check();
  await root.getByLabel('Accepted allocation amount',{exact:true}).fill('30000.00');
  await root.getByLabel('Acceptance allocation basis',{exact:true}).fill('The signed price allocation schedule assigns $30,000 to the accepted roofing system.');
  const {event:draft}=await savedCommand(page,path,()=>button(root,'Save acceptance observation').click());
  async function independentlyReview(subject,reason){
    let accepted;
    await withClaimReviewer(page,fixture,async reviewer=>{
      const facts=factsPanel(reviewer);await button(facts,'Open contract facts').click();
      const assignment=facts.getByRole('region',{name:'WIP policy assignment',exact:true});
      await assignment.getByLabel('Workpaper cutoff date',{exact:true}).fill(day);await button(assignment,'Open WIP cutoff').click();
      const section=assignment.getByRole('region',{name:'Obligation acceptances',exact:true});await button(section,'Open obligation acceptances').click();
      const item=section.getByRole('article',{name:'Acceptance ROOF-SYSTEM',exact:true});
      await button(item,'Review customer acceptance ROOF-SYSTEM').click();
      await section.getByRole('textbox',{name:'Acceptance review reason',exact:true}).fill(reason);
      accepted=(await savedCommand(reviewer,path,()=>button(section,'Verify customer acceptance').click())).event;
    },subject,navigateToCollectionJob);
    return accepted;
  }
  const approved=await independentlyReview('accepted-work-controller','Checked the signer, completed scope and original PDF.');
  assert.notEqual(draft.actor,approved.actor);
  const review=await readOnClick(page,path,button(root,'Refresh obligation acceptances'));
  assert.deepEqual([review.totals.signedPriceCents,review.totals.verifiedAllocatedCents,review.totals.unallocatedPriceCents],['10000000','3000000','7000000']);
  assert.ok(review.items.some(v=>v.status==='accepted'&&v.allocatedCents==='3000000'));assert.ok(review.items.some(v=>v.status==='pending'));
  assert.ok(JSON.stringify(approved).includes(copy.version.sha256));assert.ok(JSON.stringify(approved).includes(price.event.sha256));
  await button(roof,'Withdraw acceptance ROOF-SYSTEM').click();
  for(const [label,value] of [['Acceptance source reference','Customer signed withdrawal C-35'],['Acceptance evidence reason','Customer withdrew the certificate pending a joint inspection.'],
    ['External evidence reference','Signed customer withdrawal C-35'],['Evidence SHA-256',createHash('sha256').update('Avery Reed C-35 roof acceptance withdrawn').digest('hex')]])
    await root.getByLabel(label,{exact:true}).fill(value);
  await savedCommand(page,path,()=>button(root,'Save acceptance observation').click());
  await independentlyReview('withdrawal-controller','Checked the customer’s signed withdrawal for the roofing system.');
  const final=await readOnClick(page,path,button(root,'Refresh obligation acceptances'));
  assert.equal(final.totals.verifiedAllocatedCents,'0');assert.equal(final.totals.unallocatedPriceCents,'10000000');
  assert.ok(final.items.every(v=>v.status==='pending'));
  await root.getByLabel('Acceptance event edition',{exact:true}).fill(String(draft.revision));
  await button(root,'Open historical acceptance').click();
  const retained=root.getByRole('region',{name:'Acceptance evidence edition '+draft.revision,exact:true});
  const [download]=await Promise.all([page.waitForEvent('download'),button(retained,'Download customer acceptance evidence').click()]);
  const hash=createHash('sha256');for await(const bytes of await download.createReadStream())hash.update(bytes);
  assert.equal(hash.digest('hex'),copy.version.sha256);
  console.log('P7KH signed-in Chromium independently verified dated customer acceptance for one of two obligations and $30,000 of the $100,000 signed price. A later independently reviewed withdrawal restored the pending allocation while preserving the original signed certificate.');
}
