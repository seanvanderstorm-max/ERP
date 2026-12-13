import assert from 'node:assert/strict';
import {act,editionOption} from './group-reporting-driver.mjs';
import {onStatements} from './group-reporting-close.mjs';
export async function verify(harness){
  return onStatements(harness,'U',async({user,state})=>{
    const saved=await act(user,'prepare_group_income_statement',{trial:editionOption(state.trial),reason:'Verify external sales, job costs, internal eliminations and net income.'});
    const s=saved.result.statement;assert.deepEqual([s.revenueCents,s.costOfSalesCents,s.grossProfitCents,s.netIncomeCents],['50000','22500','27500','27500']);
    const internal=s.income.find(l=>l.code==='G-REV');assert.equal(internal.sourceCents,'1000000');assert.equal(internal.eliminationCents,'-1000000');assert.equal(internal.amountCents,'0');
    assert.equal(s.netIncomeCents,state.bs.result.statement.currentEarningsCents);
    await user.page.getByText('Net income · $275.00',{exact:true}).waitFor();
    return 'excluded $10,000 of matched internal service and tied $500 external revenue less $225 job costs to $275 income and the same earnings on the balance sheet.';
  });
}
