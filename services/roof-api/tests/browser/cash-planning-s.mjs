import assert from 'node:assert/strict';
import {act} from './cash-planning-driver.mjs';
import {onPlan,manual} from './cash-planning-factory.mjs';

export async function verify(harness){
  return onPlan(harness,async(f,initial)=>{
    let head=initial;
    for(const data of [manual('Signed deposit','2026-01-08','inflow','10000'),manual('Likely crew expense','2026-01-09','outflow','4500','expected'),manual('Possible supplement','2026-01-09','inflow','1250','scenario')]){
      head=await f.saveCash('add_manual_cash',data,head);
    }
  },async({team})=>{
    const e=await act(team,'review_confidence_bridge',{reason:'Explain every band from the underlying dated items.'});
    const w=e.result.weeks[0];
    assert.deepEqual([w.committedEndingCents,w.expectedEndingCents,w.scenarioEndingCents],['10000','5500','6750']);
    assert.equal(w.lines.length,3);assert.ok(w.lines.every(l=>l.revision===1&&/^[a-f0-9]{64}$/.test(l.sha256)));
    await team.page.getByText('Weekly cash by confidence',{exact:true}).click();
    const table=team.page.getByRole('table',{name:'Weekly confidence bridge',exact:true});await table.waitFor();
    const text=await table.locator('tbody tr').first().innerText();for(const v of ['100.00','55.00','67.50'])assert.ok(text.includes(v),text);
    return 'attributed the weekly committed, expected and scenario changes to three exact source editions, and displayed their distinct $100, $55 and $67.50 closing cash positions.';
  });
}
