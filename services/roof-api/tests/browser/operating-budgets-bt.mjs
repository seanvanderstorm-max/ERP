import assert from 'node:assert/strict';
import {seedBudgetCase} from '../../dist/tests/helpers/fixture-budget-path.js';
import {act,base,opening,pin,read,recordedScreen} from './operating-budgets-driver.mjs';
import {openBudget,operators} from './operating-budgets-scenario.mjs';

export async function verify(harness){
  const {ops,admin,reviewer}=await operators(harness);
  const {head,sample,events}=await seedBudgetCase(harness.phase,ops);
  await openBudget(admin,head.workbookId);
  await act(admin,'approve_budget',sample,{status:409});
  await openBudget(reviewer,head.workbookId);
  const approvalSelect=reviewer.page.getByRole('combobox',{name:'Budget action',exact:true});
  await approvalSelect.selectOption('approve_budget');
  const form=reviewer.page.getByRole('form',{name:/entry$/});
  await form.getByLabel('Submitted budget',{exact:true}).selectOption(head.sha256);
  const preview=form.getByLabel('Figures selected for review',{exact:true});
  assert.match(await preview.innerText(),/13,216\.01/);
  assert.match(await preview.innerText(),/87,983\.99/);
  await preview.getByText('Inspect selected budget before saving',{exact:true}).click();
  await preview.getByText('Selected budget figures',{exact:true}).first().waitFor();
  await form.getByText('Selected edition evidence',{exact:true}).click();
  await form.getByText(head.sha256,{exact:true}).waitFor();
  const returned=await act(reviewer,'return_budget',{...sample,reason:'Review the monthly working assumptions once more.'});
  assert.equal(returned.result.set.state,'draft');
  await openBudget(admin,head.workbookId);
  const withdraw=(lineRef,reason)=>({lineRef,reason});
  await act(admin,'withdraw_budget_line',withdraw('CREW','Correct the crew staffing after the reviewer returned it.'),{status:409});
  await act(admin,'withdraw_budget_line',withdraw('BURDEN','Withdraw the dependent burden before its payroll source.'));
  await act(admin,'withdraw_budget_line',withdraw('CREW','Withdraw the two-person hiring assumption.'));
  const crew=await act(admin,'plan_headcount',{...events.P9BK.data,headcount:1,reason:'Correct the approved staffing request to one position.'});
  const burden=await act(admin,'plan_labor_burden',{...events.P9BL.data,reason:'Recalculate the burden on the corrected staffing line.'});
  assert.equal(crew.result.line.annualCents,'3600000');
  assert.equal(burden.result.line.annualCents,'450000');
  const report=await act(admin,'calculate_budget',{reason:'Recalculate the returned budget for independent review.'});
  const submitted=await act(admin,'submit_budget',{report:pin(report),reason:'Submit the revised edition.'});
  await openBudget(reviewer,head.workbookId);
  const approval=await act(reviewer,'approve_budget',{submission:pin(submitted),reason:'Reviewed the revised totals and line support independently.'});
  assert.notEqual(approval.actor,submitted.actor);
  const detail=await read(reviewer,base+'/'+head.workbookId);assert.equal(detail.workbook.state,'approved');
  assert.equal(detail.workbook.approvedBaseline.report.sha256,report.sha256);
  assert.equal(detail.history.find(e=>e.sha256===events.P9BK.sha256).result.line.annualCents,'7200000');
  assert.equal(report.result.report.totals.netIncomeCents,'-4748399');
  await recordedScreen(reviewer,approval);
  const zero=await ops.save('create_budget',{...opening,title:'First company zero budget'});
  const zeroReport=await ops.save('calculate_budget',{reason:'No activity or commitments at this genuine startup.'},zero);
  const zeroSubmission=await ops.save('submit_budget',{report:pin(zeroReport),reason:'Request independent review of the zero baseline.'},zeroReport);
  await openBudget(reviewer,zero.workbookId);
  await act(reviewer,'approve_budget',{submission:pin(zeroSubmission),reason:'Independently accepted a genuine zero start.'},{
    beforeSubmit:async entry=>{await entry.getByText('This edition contains no budget lines. Approving it will establish a zero-dollar baseline.',{exact:true}).waitFor();}
  });
  return 'blocked self-approval, returned and corrected crew pay from $72,000 to $36,000 with its payroll burden, independently approved the revised figures, and displayed a zero-baseline notice before approving a separate fresh start.';
}
