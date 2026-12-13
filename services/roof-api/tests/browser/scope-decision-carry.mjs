import assert from 'node:assert/strict';
import {enterScopeSource,reopenSavedClaim,saveScopeSource} from './scope-source-entry.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {openWorksheet,saveWorksheet,setDecision,worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyDecisionCarry(page,fixture){
  const unchangedNote='Studied the ridge detail; pursue this supported difference.';
  const oldNote='Follow the original skylight drawing.';
  for(const side of ['carrier','contractor']){
    const price=side==='carrier'?'100.00':'105.00';
    await enterScopeSource(page,side,side+' source one',[
      {code:'KEEP',amount:price,sourceLocator:'Drawing A1 / ridge'},{code:'CHANGE',amount:price,sourceLocator:'Drawing A2 / skylight'}
    ]);
  }
  let sheet=await openWorksheet(page);await button(sheet,'Prepare variance worksheet').click();
  await setDecision(sheet,'KEEP','pursue_supplement',unchangedNote);
  await setDecision(sheet,'CHANGE','needs_clarification',oldNote);
  await saveWorksheet(page,fixture.claim.id,'Submit worksheet for review');
  let approved;
  await withClaimReviewer(page,fixture,async reviewer=>{
    await openWorksheet(reviewer);approved=await saveWorksheet(reviewer,fixture.claim.id,'Approve variance worksheet');
  });
  const editor=page.getByRole('region',{name:'Contractor scope',exact:true});
  await button(editor,'Revise contractor scope').click();
  await editor.getByLabel('Contractor scope reference',{exact:true}).fill('Contractor updated skylight drawing');
  await editor.getByLabel('Source locator 2',{exact:true}).fill('Drawing A3 / replacement skylight');
  const latest=await saveScopeSource(page,'contractor');assert.equal(latest.subtotalCents,'21000');
  await reopenSavedClaim(page);sheet=await openWorksheet(page);
  await button(sheet,'Revise variance worksheet').click();
  const carryPath='/v1/claims/'+fixture.claim.id+'/variance-worksheet/carry-forward';
  const [r]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===carryPath),
    button(sheet,'Review prior approved decisions').click()
  ]);
  assert.equal(r.status(),200,await r.text());
  const eligible=await r.json();assert.equal(eligible.approved.sha256,approved.sha256);
  assert.equal(eligible.contractorSha256,latest.sha256);assert.deepEqual(eligible.eligible.map(l=>l.code),['KEEP']);
  assert.ok(eligible.unavailable.some(l=>l.code==='CHANGE'&&l.reason==='source_changed'));
  const take=sheet.getByRole('checkbox',{name:'Carry approved decision for KEEP',exact:true});
  assert.equal(await take.isChecked(),false);
  assert.equal(await sheet.getByRole('checkbox',{name:'Carry approved decision for CHANGE',exact:true}).count(),0);
  await sheet.getByText(/Source facts changed/).waitFor();
  await take.check();
  const row=sheet.getByRole('group',{name:'KEEP',exact:true}),note=row.getByLabel('Review note'),chosen=row.getByLabel('Disposition');
  assert.equal(await note.inputValue(),unchangedNote);assert.equal(await chosen.inputValue(),'pursue_supplement');
  assert.equal(await note.isEditable(),false);assert.equal(await chosen.isEnabled(),false);
  const changed=sheet.getByRole('group',{name:'CHANGE',exact:true});
  assert.equal(await changed.getByLabel('Review note').inputValue(),'');
  await setDecision(sheet,'CHANGE','accept_difference','New drawing A3 supersedes the old skylight decision.');
  const prepared=await saveWorksheet(page,fixture.claim.id,'Submit worksheet for review');
  assert.equal(prepared.carryForward.worksheetRevision,approved.revision);
  assert.equal(prepared.carryForward.worksheetSha256,approved.sha256);assert.deepEqual(prepared.carryForward.codes,['KEEP']);
  assert.equal(prepared.contractor.sha256,latest.sha256);
  assert.equal(prepared.lines.find(l=>l.code==='KEEP').note,unchangedNote);
  assert.notEqual(prepared.lines.find(l=>l.code==='CHANGE').note,oldNote);
  await sheet.getByText(/Revision 3 · Prepared/).click();
  await sheet.getByText(/Carried from approved worksheet revision 2/).waitFor();
  await button(sheet,'View worksheet history').click();
  const history=sheet.getByRole('region',{name:'Saved worksheet revisions',exact:true});
  const prior=history.locator(':scope > details').filter({hasText:'Revision 2 · Approved'});
  await prior.locator('summary').click();await prior.getByText(oldNote,{exact:true}).waitFor();
  console.log('P7HS signed-in Chromium explicitly carried one independently approved decision to the new source editions, held a same-price line for fresh review after its source locator changed, and reopened the original approved notes.');
}
