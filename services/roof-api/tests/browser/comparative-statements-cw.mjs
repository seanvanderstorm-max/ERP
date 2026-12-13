import assert from 'node:assert/strict';
import {seedComparison} from '../../dist/tests/helpers/fixture-comparative-path.js';
import {setup} from './comparative-statements-team.mjs';
import {act} from './comparative-statements-driver.mjs';

export async function verify(harness){
  const {session,action,data}=await setup(harness,seedComparison);
  const event=await act(session,action,data,{beforeSubmit:async form=>{
    const treatment=form.getByLabel('Evidence for activity classification');
    await treatment.selectOption('documented_split');
    const bucket=form.getByLabel('Cash flow activity');
    assert.equal(await bucket.inputValue(),'mixed');
    await form.getByLabel('Operating signed cash movement',{exact:true}).fill('20.00');
    await form.getByLabel('Investing signed cash movement',{exact:true}).fill('-150.00');
    await form.getByLabel('Financing signed cash movement',{exact:true}).fill('0.00');
    await treatment.selectOption('single_activity');
    assert.equal(await form.getByLabel('Investing signed cash movement',{exact:true}).count(),0);
    assert.equal(await bucket.locator('option[value="mixed"]').count(),0);
    await bucket.selectOption(data.bucket);
  }});
  assert.equal(event.data.treatment,'single_activity');assert.equal(event.data.sourceReference,data.sourceReference);
  assert.ok(['operatingCents','investingCents','financingCents'].every(k=>!Object.hasOwn(event.data,k)));
  const mixed=await act(session,action,{code:'1500',treatment:'documented_split',bucket:'mixed',
    sourceReference:'Equipment workpaper, original gross movement',operatingCents:'2000',investingCents:'-15000',financingCents:'0',
    reason:'Support the split of the gross $130 equipment movement before recording any noncash exchanges.'});
  assert.equal(mixed.result.remainingCashEffectCents,'-13000');
  assert.deepEqual(mixed.result.components.map(r=>[r.bucket,r.cashEffectCents]),[['operating','2000'],['investing','-15000']]);
  return 'discarded hidden split amounts when switching to one activity, then split a gross $130 equipment movement into $20 operating inflow and $150 investing outflow and retained its workpaper reference.';
}
