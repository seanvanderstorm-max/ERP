import assert from 'node:assert/strict';
import {act,base,choice,expectWeeks,read} from './cash-planning-driver.mjs';
import {manual} from './cash-planning-factory.mjs';
import {onScenario} from './cash-planning-scenario.mjs';
import {checkedRow} from './cash-planning-projection.mjs';

export async function verify(harness){
  return onScenario(harness,(f,h)=>f.saveCash('add_manual_cash',manual('Crew milestone','2026-01-09','inflow','80000'),h),async({team,opening,startOn,scenario:s})=>{
    const [line]=s.lines;const data={line:choice(line.id),weeks:2,reason:'Rain shifts the installation crew two calendar weeks.'};
    await act(team,'defer_crew_cash',{...data,weeks:0},{status:400});
    const revised=await act(team,'defer_crew_cash',data);assert.equal(revised.result.revisedDate,'2026-01-23');
    await expectWeeks(team,s.fork.planId,startOn,'0',{3:['80000','0']});await checkedRow(team,3,'0','80000','0','80000');
    const baseline=await read(team,base+'/'+opening.planId);assert.equal(baseline.plan.weeks[0].endingCents,'80000');
    return 'shifted an $800 crew-dependent receipt two full weeks on the storm scenario, rejected a zero-week delay and preserved the January 9 deposit in the base plan.';
  });
}
