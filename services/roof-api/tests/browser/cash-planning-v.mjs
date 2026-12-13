import assert from 'node:assert/strict';
import {approveCashSnapshot} from '../../dist/tests/helpers/fixture-cash-close.js';
import {cashDocumentActual} from '../../dist/tests/helpers/fixture-cash-actual.js';
import {act,choice} from './cash-planning-driver.mjs';
import {onClose} from './cash-planning-close.mjs';

export async function verify(harness){
  return onClose(harness,async(f,s)=>{
    const {snapshot}=await approveCashSnapshot(f,s.outlay),{actual}=await cashDocumentActual(f,snapshot,s.statement);
    return {snapshot,actual};
  },async({team,snapshot,actual})=>{
    const data={snapshot:choice(snapshot.sha256),actual:choice(actual.sha256),reason:'Receipts ran $50 below forecast and payments ran $25 below forecast.'};
    const result=await act(team,'backtest_forecast_week',data);
    assert.deepEqual(result.result.variance,{openingCents:'0',inflowCents:'-5000',outflowCents:'-2500',endingCents:'-2500'});
    assert.equal(result.result.approvedObservation.sha256,actual.sha256);
    const table=team.page.getByRole('table',{name:'Weekly forecast variance',exact:true});
    const closing=table.getByRole('row').filter({hasText:'Closing'});await closing.waitFor();
    assert.match(await closing.innerText(),/1,200\.00/);assert.match(await closing.innerText(),/1,175\.00/);
    assert.match(await closing.locator('td').last().innerText(),/[-−(]\$?25\.00/);
    await act(team,'backtest_forecast_week',data,{status:409});
    return 'compared approved cash and actual statement editions, displayed actual-minus-forecast receipt, payment and closing variances with the correct signs, and refused a duplicate comparison.';
  });
}
