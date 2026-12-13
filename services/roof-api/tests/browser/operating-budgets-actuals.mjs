import assert from 'node:assert/strict';
import {createBudgetActualSeal} from '../../dist/tests/helpers/fixture-budget-seal.js';
import {operators,openBudget,seedBudgetThrough} from './operating-budgets-scenario.mjs';
import {pin} from './operating-budgets-driver.mjs';

export const firstMonth='2026-01',secondMonth='2026-02';
export const makeRows=(amount)=>[
  {code:'CASH',label:'Operating cash',classification:'asset',debitCents:amount,creditCents:'0'},
  {code:'4000',label:'Roofing service income',classification:'income',debitCents:'0',creditCents:amount}
];
export async function actualCase(harness,through,{scenario=false}={}){
  const team=await operators(harness);
  const approved=await seedBudgetThrough(scenario?'P9BY':'P9BT',team.ops);
  const source=await createBudgetActualSeal(harness.db,team.admin.ctx,team.reviewer.ctx,{month:firstMonth,balances:makeRows('37500')});
  let head=approved.head;
  const events={...approved.events},sample={
    BZ:{seal:source.groupPin,month:firstMonth,reason:'Use the single-company operating close for January.'},
    CA:{month:firstMonth,reason:'Compare January with the independently approved fiscal budget.'},
    CB:{throughMonth:secondMonth,reason:'Review year-to-date evidence and identify missing monthly actuals.'},
    CC:{month:firstMonth,account:'4000',distribution:[{branch:team.ops.branchId,department:'SERVICE',amountCents:'25000'}],
      reference:'January signed work order attribution',reason:'Allocate the supported part of January receipts.'},
    CD:{throughMonth:firstMonth,...(scenario&&through!=='CD'?{scenarioComparison:pin(events.P9BY)}:{}),
      reason:'Forecast the year from observed January and eleven planned future months.'}
  };
  async function save(key,action,data,actor='admin'){
    head=await team.ops.save(action,data,head,actor);events[key]=head;
  }
  if(through!=='BZ'){
    await save('BZ','attach_sealed_actuals',sample.BZ);
    if(['CE','CF','CG'].includes(through)){
      await save('CD','build_rolling_outlook',sample.CD);
      sample.CE={month:firstMonth,account:'4000',outlook:pin(events.CD),explanation:(through==='CG'?'+ ':'')+'Three service invoices cleared after the January cutoff.',
        reason:'Document why monthly service income came in below the approved plan.'};
      if(['CF','CG'].includes(through)){
        await save('CE','explain_variance',sample.CE);
        sample.CF={outlook:pin(events.CD),reason:'Independently checked January company actuals, working assumptions and reported differences.'};
        if(through==='CG'){
          await save('CF','approve_outlook',sample.CF,'reviewer');
          sample.CG={approval:pin(events.CF),reason:'Download the controller-approved outlook for the team review.'};
        }
      }
    }
  }
  const session=through==='CF'?team.reviewer:team.admin;
  await openBudget(session,head.workbookId);
  assert.equal(source.seal.result.netIncomeCents,'37500');
  return {...team,session,head,events,sample:sample[through],source};
}
