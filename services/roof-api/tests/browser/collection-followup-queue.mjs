import assert from 'node:assert/strict';
import {openPayerDispute,navigateToCollectionJob} from './collection-dispute-fixture.mjs';
import {afterToday} from './collection-promise-fixture.mjs';
import {createMortgageCase} from './mortgage-case-fixture.mjs';
import {addLenderDocument} from './mortgage-document-fixture.mjs';
import {enterCarrierStatement,openDepreciationFrom} from './depreciation-file-fixture.mjs';
import {chicagoToday} from './depreciation-filing-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyFollowupQueue(page,fixture){
  const mortgage=await createMortgageCase(page,fixture);
  await addLenderDocument(page,mortgage,{name:'Signed inspection form F-9',owner:'Mortgage desk',requested:afterToday(-2),due:afterToday(-1),source:'Lender checklist 408'});
  const statement=await enterCarrierStatement(page,fixture,{cap:'250.00',reference:'RECOVERABLE-7'});
  const dep=await openDepreciationFrom(page,fixture,statement),deadline=dep.area.getByRole('region',{name:'Carrier filing deadline',exact:true});
  for(const [key,val] of [['Carrier deadline date',chicagoToday()],['Carrier notice date',chicagoToday()],['Carrier issuer or desk','Carrier recoverables desk'],['Deadline source reference','Carrier filing reminder 550']]){
    await deadline.getByLabel(key,{exact:true}).fill(val);
  }
  await savedCommand(page,dep.base,()=>button(deadline,'Record carrier deadline').click());
  await navigateToCollectionJob(page);
  const dispute=await openPayerDispute(page,fixture),followup=dispute.panel.getByRole('region',{name:'Dispute follow-up',exact:true});
  await button(followup,'Assign dispute follow-up').click();
  await followup.getByLabel('Collection owner',{exact:true}).fill('Collections supervisor');
  await followup.getByRole('textbox',{name:'Evidence requested',exact:true}).fill('Original roofing worksheet');
  await followup.getByRole('textbox',{name:'Next collection action',exact:true}).fill('Meet payer to review worksheet');
  await followup.getByLabel('Follow-up due date',{exact:true}).fill(chicagoToday());
  await savedCommand(page,dispute.base+'/'+dispute.dispute.id,()=>button(followup,'Save dispute follow-up').click());
  await button(page.getByRole('navigation',{name:'Main navigation'}),'Jobs').click();
  await button(page,'Collection follow-up queue').click();
  const queue=page.getByRole('region',{name:'Collection follow-up queue',exact:true});
  async function find(status,kind='all',owner=''){
    await queue.getByRole('combobox',{name:'Collection due status',exact:true}).selectOption(status);
    await queue.getByRole('combobox',{name:'Collection source type',exact:true}).selectOption(kind);
    await queue.getByLabel('Collection owner filter',{exact:true}).fill(owner);
    const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname==='/v1/collections/follow-up-queue'),
      button(queue,'Find collection follow-ups').click()]);assert.equal(r.status(),200,await r.text());return (await r.json()).items;
  }
  const all=await find('due_or_overdue');
  assert.deepEqual(new Set(all.map(i=>i.kind)),new Set(['dispute','mortgage_case','depreciation']));
  const [late]=await find('overdue','mortgage_case','Mortgage desk');assert.equal(late.daysOverdue,1);
  async function open(row,proof){
    const article=queue.getByRole('article',{name:'Collection follow-up '+row.title,exact:true});
    await button(article,'Open follow-up source').click();
    const source=page.getByRole('region',{name:'Collection follow-up source',exact:true});
    await source.getByText(proof).first().waitFor();
    await button(source,'Back to collection follow-ups').click();
  }
  await open(late,/Lender checklist 408/);
  const [assigned]=await find('due_today','dispute','Collections supervisor');assert.equal(assigned.recordId,dispute.dispute.id);
  await open(assigned,/Original roofing worksheet/);
  const [carrier]=await find('due_today','depreciation');assert.equal(carrier.claimId,fixture.claim.id);
  await open(carrier,/Carrier filing reminder 550/);
  console.log('P7JK signed-in Chromium found an overdue lender item, a due-today carrier deadline and an assigned payer dispute together; filtered the queue by due status, source and owner, then reopened the exact evidence for all three.');
}
