import assert from 'node:assert/strict';
import {cashBankWeek} from '../../dist/tests/helpers/fixture-cash-actual.js';
import {act,base,choice,choosePlan,read} from './cash-planning-driver.mjs';
import {documentField} from './cash-planning-documents.mjs';
import {onClose} from './cash-planning-close.mjs';

export async function verify(harness){
  return onClose(harness,async f=>cashBankWeek(f),async({team,active,bankReview,revisedStatement})=>{
    const data={weekStart:'2026-01-05',sourceKind:'accepted_bank_review',bankReview:choice(bankReview.id),reason:'Compared the accepted bank review with the forecast.'};
    await team.page.getByRole('combobox',{name:'Forecast action'}).selectOption('record_weekly_actual');
    const entry=team.page.getByRole('form',{name:'Record actual weekly cash entry'});
    await entry.getByLabel('Observed week starting Monday').fill('2026-01-12');
    const [weekOptions]=await Promise.all([team.page.waitForResponse(r=>new URL(r.url()).pathname===base+'/bank-review-sources'&&new URL(r.url()).searchParams.get('weekStart')==='2026-01-12'),
      entry.getByLabel('Actual cash evidence').selectOption('accepted_bank_review')]);
    assert.equal((await weekOptions.json()).items.length,0);assert.equal(await entry.getByLabel('Accepted bank review').locator('option[value="'+bankReview.id+'"]').count(),0);
    const first=await act(team,'record_weekly_actual',data);assert.deepEqual(first.data.bankReview,bankReview);
    assert.deepEqual(first.result.amounts,{openingCents:'100000',inflowCents:'55000',outflowCents:'37500',closingCents:'117500'});
    const approve={observation:choice(first.sha256),reason:'Independently reviewed the statement totals.'};
    await act(team,'approve_weekly_actual',approve,{status:409});
    const reviewer=await harness.login('controller');await choosePlan(reviewer,active.planId);
    const accepted=await act(reviewer,'approve_weekly_actual',approve);
    await team.page.reload();await team.page.getByRole('button',{name:'Cash forecast',exact:true}).click();await choosePlan(team,active.planId);
    const correction={...data,sourceKind:'private_statement',statement:revisedStatement,bankReview:undefined,openingCents:'100000',inflowCents:'55500',
      outflowCents:'37500',closingCents:'118000',supersedes:choice(accepted.sha256),reason:'Checked corrected deposited amount.'};
    delete correction.bankReview;
    await act(team,'record_weekly_actual',{...correction,closingCents:'118001'},{status:400,extra:documentField});
    const revised=await act(team,'record_weekly_actual',correction,{extra:documentField});
    assert.deepEqual(revised.data.statement,revisedStatement);assert.equal(revised.result.amounts.closingCents,'118000');
    const detail=await read(team,base+'/'+active.planId);
    assert.equal(detail.history.find(e=>e.sha256===accepted.sha256).result.amounts.closingCents,'117500');
    return 'derived $1,175 actual closing cash from an accepted bank review, rejected the wrong week and self-approval, then linked a corrected private statement while preserving the originally approved $1,175.';
  });
}
