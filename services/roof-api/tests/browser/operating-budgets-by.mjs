import assert from 'node:assert/strict';
import {act,base,pin,read,recordedScreen} from './operating-budgets-driver.mjs';
import {runCase} from './operating-budgets-scenario.mjs';

export const verify=harness=>runCase(harness,'compare_scenario',async({event,events,session,sample})=>{
  const c=event.result.comparison;
  assert.equal(c.assumptions.length,3);
  assert.equal(c.baseline.sha256,events.P9BT.sha256);
  assert.equal(c.totals.differenceCents,'786000');
  assert.equal(c.totals.baselineNetIncomeCents,'-8798399');
  assert.equal(c.totals.scenarioNetIncomeCents,'-8012399');
  assert.equal(c.months.reduce((n,m)=>n+BigInt(m.differenceCents),0n),786000n);
  const comparison=session.page.getByRole('region',{name:'Scenario profit comparison',exact:true});
  await comparison.getByText('Inspect scenario accounts and assumptions',{exact:true}).click();
  await comparison.getByRole('combobox',{name:'Scenario detail month',exact:true}).selectOption('2026-02');
  const costs=comparison.getByRole('table',{name:'Scenario detail by account',exact:true})
    .getByRole('row').filter({has:session.page.getByRole('rowheader',{name:'5000',exact:true})});
  for(const value of ['$600.00','$720.00','$120.00'])await costs.getByRole('cell',{name:value,exact:true}).waitFor();
  await comparison.getByText(/direct cost · 20\.00% · Edition/).waitFor();
  const corrected=await act(session,'stress_sales',{scenario:pin(events.P9BU),changeBps:500,
    reason:'Reduce the selling-price assumption from ten to five percent.'});
  assert.equal(corrected.result.replaces.sha256,events.P9BV.sha256);
  const revised=await act(session,'compare_scenario',sample);
  assert.equal(revised.result.comparison.assumptions.length,3);
  assert.equal(revised.result.comparison.totals.differenceCents,'726000');
  const {history}=await read(session,base+'/'+event.workbookId);
  assert.equal(history.find(e=>e.sha256===event.sha256).result.comparison.totals.differenceCents,'786000');
  await recordedScreen(session,revised);
  return 'drilled into February’s $600 baseline and $720 modeled materials cost, tied all changes to a $7,860 annual improvement, and reproduced it after a replacement assumption revised the improvement to $7,260.';
});
