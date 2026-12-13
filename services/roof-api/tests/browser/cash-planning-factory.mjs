import {cashFixture,openingData} from '../../dist/tests/helpers/cash-planning-fixture.js';
import {choosePlan} from './cash-planning-driver.mjs';

export async function onPlan({db,login},setup,work){
  const f=await cashFixture(db);
  try{
    const opening=await f.active();
    const scenario=await setup(f,opening);
    const team=await login('planner');await choosePlan(team,opening.planId);
    return await work({f,opening,team,scenario,startOn:openingData.startOn});
  }finally{await f.close();}
}

export function manual(label,date,direction,amountCents,confidence='committed'){
  return {label,date,direction,amountCents,confidence,reason:'Dated synthetic assumption for '+label+'.'};
}
