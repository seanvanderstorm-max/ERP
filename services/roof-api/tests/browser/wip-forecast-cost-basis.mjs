import assert from 'node:assert/strict';
import {makePublishedForecast,enterPublishedForecast} from './wip-forecast-fixture.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyForecastCostBasis(page,fixture){
  const f=await makePublishedForecast(page,fixture,{labor:'-35000.00',overheadEstimate:'5000.00'});
  async function assess(event,expected,code=null,zone=f.area){
    const saved=zone.getByRole('region',{name:'Saved cost forecast edition '+event.revision,exact:true});
    const {assessment:a}=await readOnClick(page,f.path+'/revisions/'+event.revision+'/cost-basis',button(saved,'Assess forecast cost basis'));
    assert.deepEqual([a.grossForecastCents,a.eligibleForecastCents,a.eligibleActualCents,a.canMeasure,a.progressBasisPoints],expected);
    const panel=saved.getByRole('region',{name:'Forecast cost basis',exact:true});
    if(code){
      assert.ok(a.exceptions.some(x=>x.code===code));
      await panel.getByText('Unavailable',{exact:true}).first().waitFor();
    }
    return {panel,a};
  }
  const zero=await assess(f.event,['500000','0','3200000',false,null],'zero_eligible_forecast');
  await button(zero.panel,'Inspect cost basis Labor').click();
  await button(zero.panel,'Open basis cost CREW-32 · 1').click();
  await zero.panel.getByText(f.state.items[0].event.data.evidence.sha256,{exact:true}).waitFor();
  const neg=await enterPublishedForecast(page,f.area,f.path,{labor:'-36000.00',overheadEstimate:'5000.00',reason:'Vendor confirmed a further expected $1,000 credit.'});
  await assess(neg,['400000','-100000','3200000',false,null],'negative_eligible_forecast');
  const corrected=await enterPublishedForecast(page,f.area,f.path,{labor:'45000.00',overheadEstimate:'5000.00',reason:'Updated signed crew schedule replaces the disputed credits assumption.'});
  const usable=await assess(corrected,['8500000','8000000','3200000',true,'4000']);assert.ok(!usable.a.exceptions.some(x=>x.code==='zero_eligible_forecast'||x.code==='negative_eligible_forecast'));
  await f.area.getByLabel('Forecast edition to open',{exact:true}).fill('1');await button(f.area,'Open cost forecast edition').click();
  const old=f.area.getByRole('region',{name:'Historical cost forecast',exact:true});
  const oldZero=await assess(f.event,['500000','0','3200000',false,null],'zero_eligible_forecast',old);
  assert.equal(oldZero.a.sha256,zero.a.sha256);
  console.log('P7KF signed-in Chromium showed zero and negative eligible forecasts as separate exceptions even with positive gross forecasts. An updated $80,000 eligible basis supported 40% progress on $32,000 of actual cost; the original zero-basis exception and invoice evidence remained available.');
}
