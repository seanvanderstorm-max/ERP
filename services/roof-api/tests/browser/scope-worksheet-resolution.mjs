import assert from 'node:assert/strict';
import {reopenSavedClaim,saveScopeSource} from './scope-source-entry.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {afterDays,startWorksheetWithQuestions} from './scope-worksheet-clarifications.mjs';
import {openWorksheet,saveWorksheet,setDecision,worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyQuestionResolution(page,fixture){
  const {prepared,audit,questions,path}=await startWorksheetWithQuestions(page,fixture);
  const old=await audit(),target=old.items.find(x=>x.line.key==='RF'),sibling=old.items.find(x=>x.line.key==='FLASH');
  const contractor=page.getByRole('region',{name:'Contractor scope',exact:true});
  await button(contractor,'Revise contractor scope').click();
  await contractor.getByRole('group',{name:'Scope line 1',exact:true}).getByLabel('Line amount (USD)',{exact:true}).fill('120.00');
  await contractor.getByLabel('Contractor scope reference',{exact:true}).fill('Contractor price revision');
  await saveScopeSource(page,'contractor');
  await reopenSavedClaim(page);const sheet=await openWorksheet(page);
  await button(sheet,'Revise variance worksheet').click();
  for(const code of ['RF','FLASH'])await setDecision(sheet,code,'needs_clarification','Updated worksheet '+code);
  const next=await saveWorksheet(page,fixture.claim.id,'Submit worksheet for review');
  assert.equal(next.revision,2);assert.notEqual(next.sha256,prepared.sha256);
  const date=afterDays(0),evidence='Field photographs · sheet A2 / image 18',answer='Photograph 18 confirms the original ridge run.';
  await withClaimReviewer(page,fixture,async reviewer=>{
    const independent=await openWorksheet(reviewer);
    await button(independent,'Open worksheet questions').click();
    const region=reviewer.getByRole('region',{name:'Worksheet clarification questions',exact:true});
    const card=code=>region.getByRole('article',{name:'Worksheet question '+code,exact:true});
    const record=card('RF');
    await button(record,'Resolve worksheet question').click();
    await record.getByLabel('Evidence date',{exact:true}).fill(date);
    await record.getByLabel('Evidence reference',{exact:true}).fill(evidence);
    await record.getByLabel('Clarification answer',{exact:true}).fill(answer);
    const [saved]=await Promise.all([
      reviewer.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===path),
      button(record,'Save clarification evidence').click()
    ]);
    assert.equal(saved.status(),201,await saved.text());
    const final=await audit(),resolved=final.items.find(x=>x.id===target.id),remaining=final.items.find(x=>x.id===sibling.id);
    assert.equal(final.openCount,1);assert.deepEqual(remaining,sibling);
    assert.equal(resolved.status,'resolved');assert.equal(resolved.worksheet.sha256,prepared.sha256);
    assert.deepEqual(resolved.line,target.line);assert.equal(resolved.line.line.differenceCents,'1000');
    assert.equal(resolved.resolution.evidenceDate,date);assert.equal(resolved.resolution.evidenceReference,evidence);
    assert.equal(resolved.resolution.answer,answer);assert.notEqual(resolved.resolution.resolvedBy,target.askedBy);
    const filter=region.getByRole('combobox',{name:'Question status',exact:true});
    await filter.selectOption('resolved');
    await card('FLASH').waitFor({state:'detached'});await record.getByText('Resolved',{exact:true}).waitFor();
    const details=await record.innerText();
    for(const word of [questions[0].text,target.ownerName,target.dueDate,date,evidence,answer])assert.ok(details.includes(word),details);
    assert.equal(await button(record,'Resolve worksheet question').count(),0);
    await filter.selectOption('open');
    await record.waitFor({state:'detached'});await card('FLASH').getByText('Open',{exact:true}).waitFor();
    assert.ok((await card('FLASH').innerText()).includes(sibling.dueDate));
  });
  console.log('P7HQ signed-in Chromium resolved one original worksheet line with dated evidence after a newer price and worksheet, verified the resolving operator and historical $10 discrepancy, and kept the sibling question open at its own deadline.');
}
