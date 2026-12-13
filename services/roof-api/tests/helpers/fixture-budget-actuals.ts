import {budgetPin,budgetFixture} from './fixture-budget.js';
import {seedBudgetThrough} from './fixture-budget-path.js';
import {createBudgetActualSeal} from './fixture-budget-seal.js';
import type {V} from '../../src/operating-budgets/model.js';

export const january='2026-01';
export const actualReason='Controller working paper for the Texas operating budget.';
export async function populateActualSeal(f:Awaited<ReturnType<typeof budgetFixture>>,period=january,amount='37500'){
  return createBudgetActualSeal(f.db,f.admin,f.reviewer,{month:period,balances:[
    {code:'CASH',label:'Checking',classification:'asset',debitCents:amount,creditCents:'0'},
    {code:'4000',label:'Roofing service income',classification:'income',debitCents:'0',creditCents:amount},
  ]});
}
/** Independent, real entity close and a separate reviewed operating baseline. */
export async function seedActualBudget(f:Awaited<ReturnType<typeof budgetFixture>>,until:string){
  const branch=f.admin.branchIds[0]!;
  const seeded=await seedBudgetThrough('P9BT',{branchId:branch,save:f.saveBudget});
  let head=seeded.head!;
  const events:Record<string,V>={...seeded.events};
  const sealed=await populateActualSeal(f);
  const payloads:Record<string,()=>V>={
    P9BZ:()=>({month:january,seal:sealed.groupPin}),
    P9CA:()=>({month:january}),
    P9CB:()=>({throughMonth:'2026-02'}),
    P9CC:()=>({month:january,account:'4000',distribution:[{branch,department:'SERVICE',amountCents:'22500'}],reference:'Invoice register reviewed in January.'}),
    P9CD:()=>({throughMonth:january}),
    P9CE:()=>({outlook:budgetPin(events.P9CD!),month:january,account:'4000',explanation:'=January collections followed the slower installation schedule.'}),
    P9CF:()=>({outlook:budgetPin(events.P9CD!)}),
    P9CG:()=>({approval:budgetPin(events.P9CF!)}),
  };
  const actions={P9BZ:'attach_sealed_actuals',P9CA:'compare_month',P9CB:'compare_year_to_date',P9CC:'attribute_actuals',
    P9CD:'build_rolling_outlook',P9CE:'explain_variance',P9CF:'approve_outlook',P9CG:'export_outlook'};
  for(const [phase,action] of Object.entries(actions)){
    const data:V={...payloads[phase]!(),reason:actualReason};
    const actor=phase==='P9CF'?'reviewer':'admin';
    if(phase===until)return {head,events,data,actor,action,branch,sealed};
    head=await f.saveBudget(action,data,head,actor);events[phase]=head;
  }
  throw Error('Unknown actuals test phase '+until);
}
