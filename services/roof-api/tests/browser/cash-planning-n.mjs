import assert from 'node:assert/strict';
import {act,base,read} from './cash-planning-driver.mjs';
import {onPlan,manual} from './cash-planning-factory.mjs';

export async function verify(harness){
  return onPlan(harness,async(f,opening)=>{
    const first=await f.saveCash('add_manual_cash',manual('Contract deposit','2026-01-08','inflow','50000'),opening);
    return f.saveCash('add_manual_cash',manual('Roof material due','2026-01-15','outflow','32500'),first);
  },async({opening,team})=>{
    await act(team,'set_liquidity_floor',{floorCents:'20000',reason:'Operating account working cash reserve.'});
    let p=(await read(team,base+'/'+opening.planId)).plan;
    assert.equal(p.liquidity.firstBreach.week,2);assert.equal(p.liquidity.firstBreach.shortfallCents,'2500');
    const view=team.page.getByRole('region',{name:'Cash floor outlook'});await view.getByText(/First projected shortfall/).waitFor();
    assert.match(await view.innerText(),/2026-01-12/);assert.match(await view.innerText(),/25\.00 below/);
    await act(team,'add_manual_cash',manual('Released deposit','2026-01-13','inflow','2500'));
    await view.getByText('All 13 projected closing balances meet the floor.').waitFor();
    p=(await read(team,base+'/'+opening.planId)).plan;assert.equal(p.liquidity.firstBreach,null);
    return 'found the first $25 cash-floor shortfall in the week of January 12 and recalculated all thirteen weeks when an additional supported $25 receipt brought closing cash precisely to the floor.';
  });
}
