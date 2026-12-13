import assert from 'node:assert/strict';
import {act,expectWeeks,plusDays} from './cash-planning-driver.mjs';
import {onPlan,manual} from './cash-planning-factory.mjs';
import {checkedRow} from './cash-planning-projection.mjs';

export async function verify(harness){
  return onPlan(harness,async()=>null,async({opening,team,startOn})=>{
    const incoming=await act(team,'add_manual_cash',manual('Roof deposit',plusDays(startOn,6),'inflow','60000','committed'));
    const outgoing=await act(team,'add_manual_cash',manual('Crew supplies',plusDays(startOn,7),'outflow','40000','expected'));
    await act(team,'add_manual_cash',manual('Zero payment',startOn,'outflow','0','expected'),{status:400});
    await act(team,'add_manual_cash',manual('Contingent storm claim',plusDays(startOn,13),'inflow','12500','scenario'));
    const detail=await expectWeeks(team,opening.planId,startOn,'0',{1:['60000','0'],2:['0','40000']});
    assert.equal(detail.plan.lines.length,3);
    assert.ok(detail.plan.lines.some(row=>row.label==='Contingent storm claim'&&row.confidence==='scenario'));
    assert.equal(outgoing.revision,incoming.revision+1);
    await checkedRow(team,1,'0','60000','0','60000');await checkedRow(team,2,'60000','0','40000','20000');
    const table=team.page.getByRole('table',{name:'Forecast cash items',exact:true});
    const first=table.getByRole('row').filter({hasText:'Roof deposit'}),second=table.getByRole('row').filter({hasText:'Crew supplies'});
    await first.waitFor();assert.match(await first.innerText(),/600\.00/);assert.match(await second.innerText(),/400\.00/);
    const scenario=table.getByRole('row').filter({hasText:'Contingent storm claim'});assert.match(await scenario.innerText(),/scenario/i);
    return 'placed the $600 Sunday receipt and $400 Monday payment in separate cash weeks, carried $200 through the horizon, and kept the $125 scenario-only receipt outside expected cash.';
  });
}
