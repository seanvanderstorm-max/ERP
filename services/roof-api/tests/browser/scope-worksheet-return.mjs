import assert from 'node:assert/strict';
import {enterScopeSource,reopenSavedClaim,saveScopeSource} from './scope-source-entry.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {openWorksheet,saveWorksheet,setDecision,worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyWorksheetReturn(page,fixture){
  const id=fixture.claim.id;
  await enterScopeSource(page,'carrier','Carrier measurement 1',[{code:'RF',amount:'100.00'}]);
  const firstSource=await enterScopeSource(page,'contractor','Contractor quote 1',[{code:'RF',amount:'110.00'}]);
  let sheet=await openWorksheet(page);
  await button(sheet,'Prepare variance worksheet').click();
  await setDecision(sheet,'RF','needs_clarification','Compare contractor pricing to site notes.');
  const prepared=await saveWorksheet(page,id,'Submit worksheet for review');
  assert.equal(prepared.status,'prepared');assert.equal(prepared.differenceCents,'1000');
  assert.equal(await button(sheet,'Return worksheet for correction').count(),0);
  const editor=page.getByRole('region',{name:'Contractor scope',exact:true});
  await button(editor,'Revise contractor scope').click();
  await editor.getByLabel('Contractor scope reference',{exact:true}).fill('Contractor quote 2');
  await editor.getByRole('group',{name:'Scope line 1'}).getByLabel('Line amount (USD)',{exact:true}).fill('120.00');
  const updated=await saveScopeSource(page,'contractor');

  await withClaimReviewer(page,fixture,async reviewer=>{
    const review=await openWorksheet(reviewer);
    await button(review,'Return worksheet for correction').waitFor();
    assert.equal(await button(review,'Approve variance worksheet').count(),0);
    await button(review,'Return worksheet for correction').click();
    const reason='Use the revised contractor quote and identify the change.';
    await review.getByLabel('Correction request',{exact:true}).fill(reason);
    const returned=await saveWorksheet(reviewer,id,'Confirm worksheet return');
    assert.equal(returned.status,'returned');assert.equal(returned.revision,2);
    assert.equal(returned.returnReason,reason);assert.equal(returned.previousSha256,prepared.sha256);
    assert.equal(returned.contractor.sha256,firstSource.sha256);assert.equal(returned.differenceCents,'1000');
    assert.deepEqual(returned.lines,prepared.lines);assert.notEqual(returned.actor,prepared.preparedBy);
    await reopenSavedClaim(page);sheet=await openWorksheet(page);
    await sheet.getByText(/Revision 2 · Returned for correction/).waitFor();
    await sheet.getByText('Correction requested · '+reason,{exact:true}).waitFor();
    await button(sheet,'Revise variance worksheet').click();
    await setDecision(sheet,'RF','pursue_supplement','Reviewed the dated new quote and the twenty dollar difference.');
    const corrected=await saveWorksheet(page,id,'Submit worksheet for review');
    assert.equal(corrected.revision,3);assert.equal(corrected.previousSha256,returned.sha256);
    assert.equal(corrected.preparedBy,prepared.preparedBy);assert.equal(corrected.contractor.sha256,updated.sha256);
    assert.equal(corrected.differenceCents,'2000');assert.notEqual(corrected.lines[0].note,prepared.lines[0].note);
    await button(review,'Refresh worksheet').click();
    await review.getByText(/Revision 3 · Prepared/).waitFor();
    const approved=await saveWorksheet(reviewer,id,'Approve variance worksheet');
    assert.equal(approved.revision,4);assert.equal(approved.previousSha256,corrected.sha256);
    assert.deepEqual(approved.lines,corrected.lines);assert.notEqual(approved.actor,approved.preparedBy);
    await button(review,'View worksheet history').click();
    const history=reviewer.getByRole('region',{name:'Saved worksheet revisions'});
    const original=history.locator(':scope > details').filter({hasText:'Revision 1 · Prepared'});
    await original.locator('summary').click();
    assert.ok((await original.innerText()).includes('Contractor quote 1'));
    await history.getByText(/Revision 2 · Returned for correction/).click();
    await history.getByText('Correction requested · '+reason,{exact:true}).waitFor();
    await history.getByText(/Revision 4 · Approved/).waitFor();
  });
  console.log('P7HO signed-in Chromium returned an outdated prepared worksheet with a separate reviewer, preserved its original $10 variance and source pins, and approved the preparer’s corrected $20 revision with a complete four-revision history.');
}
