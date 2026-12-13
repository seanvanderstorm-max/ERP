import assert from 'node:assert/strict';
import {runCase} from './operating-budgets-scenario.mjs';
import {searchPastTwoThousand} from './operating-budgets-search.mjs';

export const verify=harness=>runCase(harness,'calculate_budget',async({event,db,session,login})=>{
  const r=event.result.report;
  assert.equal(r.months.length,12);
  assert.deepEqual(r.totals,{incomeCents:'1321601',costOfSalesCents:'720000',grossProfitCents:'601601',grossMarginBps:'4552',
    expenseCents:'9400000',capexCents:'1200000',netIncomeCents:'-8798399'});
  const shop=r.months[0].rows.filter(row=>row.code==='6200');
  assert.equal(shop.reduce((n,r)=>n+BigInt(r.amountCents),0n),25000n);
  await searchPastTwoThousand(db,session);
  await session.page.getByRole('button',{name:'RoofUs dashboard',exact:true}).click();
  const start=session.page.getByLabel('Fresh-start finance setup',{exact:true});
  if(!await start.evaluate(el=>el.open))await start.getByText('Start fresh in RoofUs',{exact:true}).click();
  await start.getByRole('button',{name:'Open operating budgets',exact:true}).click();
  await session.page.getByRole('heading',{name:'Operating budgets',exact:true,level:1}).waitFor();
  const ops=await login('operations-only',{grants:session.ctx.grants.filter(g=>!g.startsWith('finance:')),open:false});
  await ops.page.getByRole('heading',{name:'Your workspace',level:1,exact:true}).waitFor();
  assert.equal(await ops.page.getByLabel('Fresh-start finance setup',{exact:true}).count(),0);
  return 'tied $13,216.01 revenue, $94,000 expense and $12,000 separate capex, opened a budget beyond 2,002 earlier records, and verified the fresh-company shortcut respected finance permissions.';
});
