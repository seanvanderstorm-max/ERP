import assert from 'node:assert/strict';
import {forecastBillFixture} from '../../dist/tests/helpers/fixture-cash-bill.js';
import {forecastPlanVolume} from '../../dist/tests/helpers/fixture-cash-volume.js';
import {act,base,choice,expectWeeks,read} from './cash-planning-driver.mjs';
import {onPlan} from './cash-planning-factory.mjs';
import {checkedRow} from './cash-planning-projection.mjs';

export async function verify(harness){
  return onPlan(harness,async f=>forecastBillFixture(f.db,'2026-01-07'),async({f,opening,team,scenario:s,startOn})=>{
    const sources=async kind=>(await read(team,base+'/sources?kind='+kind+'&jobId='+s.jobId)).items;
    const order=(await sources('purchase'))[0];assert.equal(order.matchedBillCents,'0');
    const data={purchase:choice(order.id,s.jobId),date:'2026-01-21',confidence:'committed'};
    await act(team,'plan_purchase_commitment',data);
    const {bill}=await s.prepareBill(),ap=(await sources('bill')).find(row=>row.id===bill.id);
    await act(team,'plan_vendor_payment',{bill:choice(bill.id,s.jobId),date:'2026-01-14',confidence:'expected'});
    const revised=(await sources('purchase')).find(v=>v.id===order.id);
    assert.ok(BigInt(revised.matchedBillCents)>0n);assert.equal(BigInt(revised.amountCents)+BigInt(revised.matchedBillCents),BigInt(order.grossCents));
    const info=await expectWeeks(team,opening.planId,startOn,'0',{2:['0',ap.amountCents],3:['0',revised.amountCents]});
    assert.equal(info.plan.lines.find(l=>l.sourceKind==='purchase').amountCents,revised.amountCents);
    await checkedRow(team,3,String(-BigInt(ap.amountCents)),'0',revised.amountCents,String(-BigInt(ap.amountCents)-BigInt(revised.amountCents)));
    const volume=await forecastPlanVolume(f,2002);
    await team.page.reload();await team.page.getByRole('button',{name:'Cash forecast',exact:true}).click();
    const choices=team.page.getByRole('combobox',{name:'Forecast plans',exact:true});
    await choices.waitFor();assert.equal(await choices.locator('option[value="'+volume.lateId+'"]').count(),0);
    const requestPages=new Set();
    const collect=response=>{const url=new URL(response.url());if(url.pathname===base&&url.searchParams.has('afterId'))requestPages.add(url.searchParams.get('afterId'));};
    team.page.on('response',collect);
    try{
      await team.page.getByLabel('Find forecasts by name',{exact:true}).fill(volume.title);
      await team.page.getByRole('button',{name:'Search all forecasts',exact:true}).click();
      await choices.locator('option[value="'+volume.lateId+'"]').waitFor({state:'attached',timeout:120000});
      assert.ok(requestPages.size>=40,'The browser did not search through 2,000 earlier plans.');
      const [loaded]=await Promise.all([team.page.waitForResponse(r=>new URL(r.url()).pathname===base+'/'+volume.lateId),choices.selectOption(volume.lateId)]);
      assert.equal((await loaded.json()).plan.title,volume.title);assert.equal(await choices.inputValue(),volume.lateId);
      await checkedRow(team,1,'0','0','0','0');
    }finally{team.page.off('response',collect);}
    return 'netted an actual accepted supplier bill against issued purchase commitments and used the signed-in paged plan search to open a genuine approved forecast beyond 2,002 earlier records.';
  });
}
