import assert from 'node:assert/strict';
import {forecastBillFixture} from '../../dist/tests/helpers/fixture-cash-bill.js';
import {act,base,choice,money,read} from './cash-planning-driver.mjs';
import {onScenario} from './cash-planning-scenario.mjs';
import {checkedRow} from './cash-planning-projection.mjs';

export async function verify(harness){
  return onScenario(harness,async(f,h)=>{
    const s=await forecastBillFixture(f.db,'2026-01-07'),{bill}=await s.prepareBill();
    const seed=(await f.get(base+'/sources?kind=bill&jobId='+s.jobId)).json().items.find(i=>i.id===bill.id);
    return f.saveCash('plan_vendor_payment',{bill:seed.pin,date:'2026-01-08',confidence:'committed'},h);
  },async({team,opening,scenario:s})=>{
    const [line]=s.lines,data={line:choice(line.id),priceBps:125,termDays:7,reason:'Supplier proposes a 1.25% increase and seven additional days.'};
    await act(team,'stress_supplier_cash',{...data,priceBps:0,termDays:0},{status:400});
    const expected=(BigInt(line.amountCents)*10125n+5000n)/10000n;
    const event=await act(team,'stress_supplier_cash',data,{extra:async(form,field)=>{
      if(field.key==='reason'){
        const preview=form.locator('p[aria-live="polite"]').filter({hasText:'Supplier price assumption'});
        await preview.waitFor();const text=(await preview.innerText()).replaceAll(',','');
        assert.ok(text.includes('$'+money(line.amountCents)+' on 2026-01-08 → $'+money(expected)+' on 2026-01-15'),text);
        assert.ok(text.includes('1.25%')&&text.includes('7 days'),text);
      }
      return false;
    }});
    assert.equal(event.result.revisedCents,String(expected));assert.equal(event.result.revisedDate,'2026-01-15');
    await checkedRow(team,2,'0','0',String(expected),String(-expected));
    assert.equal((await read(team,base+'/'+opening.planId)).plan.weeks[0].outflowCents,line.amountCents);
    return 'applied a 1.25% quote increase and seven-day terms extension to an actual supplier bill in a scenario, checked cent rounding and preserved the original bill forecast.';
  });
}
