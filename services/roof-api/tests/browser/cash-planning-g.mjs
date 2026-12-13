import assert from 'node:assert/strict';
import {forecastBillFixture} from '../../dist/tests/helpers/fixture-cash-bill.js';
import {act,choice,expectWeeks,money} from './cash-planning-driver.mjs';
import {onPlan} from './cash-planning-factory.mjs';
import {checkedRow,native} from './cash-planning-projection.mjs';

export async function verify(harness){
  return onPlan(harness,async f=>{
    const s=await forecastBillFixture(f.db,'2026-01-07');return {...s,...await s.prepareBill()};
  },async({opening,team,scenario:s,startOn})=>{
    const bill=await native(team,'bill',s.jobId,s.bill.id),amount=s.bill.packet.calculation.totalCents;
    assert.equal(bill.amountCents,amount);assert.ok(BigInt(amount)>0n);
    const data={bill:choice(bill.id,s.jobId),date:'2026-01-13',confidence:'committed'};
    const event=await act(team,'plan_vendor_payment',data);assert.deepEqual(event.data.bill,bill.pin);
    await act(team,'plan_vendor_payment',data,{status:409});
    await expectWeeks(team,opening.planId,startOn,'0',{2:['0',amount]});
    await checkedRow(team,2,'0','0',amount,String(-BigInt(amount)));
    await team.page.getByText('Supplier payment schedule',{exact:true}).first().click();
    const table=team.page.getByRole('table',{name:'Supplier payment schedule',exact:true});
    assert.ok((await table.innerText()).replaceAll(',','').includes(money(amount)));
    return 'selected the accepted supplier bill by its job, scheduled its supported gross cash payment in week two and confirmed the supplier schedule counted it only once.';
  });
}
