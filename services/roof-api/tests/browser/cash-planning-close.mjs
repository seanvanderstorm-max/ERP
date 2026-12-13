import {cashFixture} from '../../dist/tests/helpers/cash-planning-fixture.js';
import {cashCloseSeed} from '../../dist/tests/helpers/fixture-cash-close.js';
import {choosePlan} from './cash-planning-driver.mjs';

export async function onClose({db,login},setup,work){
  const f=await cashFixture(db);
  try{
    const seed=await cashCloseSeed(f);
    const extra=await setup(f,seed);
    const team=await login('planner');await choosePlan(team,seed.active.planId);
    return await work({f,team,...seed,...extra});
  }finally{await f.close();}
}
