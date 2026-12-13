import assert from 'node:assert/strict';
import {tenantAOtherEntity} from '../../dist/tests/helpers/principals.js';
import {act,base,read,recordedScreen} from './operating-budgets-driver.mjs';
import {actualCase,firstMonth,secondMonth} from './operating-budgets-actuals.mjs';

export async function verify(harness){
  const {session,source,sample,login}=await actualCase(harness,'BZ');
  await act(session,'attach_sealed_actuals',{...sample,month:secondMonth},{status:409});
  const event=await act(session,'attach_sealed_actuals',sample);
  assert.equal(event.result.month,firstMonth);
  assert.equal(event.result.seal.sha256,source.seal.sha256);
  assert.equal(event.result.netIncomeCents,'37500');
  assert.equal(event.result.rows.find(r=>r.code==='4000').amountCents,'37500');
  assert.equal(event.result.rows.some(r=>r.code==='CASH'),false);
  await recordedScreen(session,event);
  const other=await login('other-entity-budget-reader',{scope:tenantAOtherEntity});
  assert.deepEqual((await read(other,base+'?search=Texas%20annual%20operating%20budget')).items,[]);
  await read(other,base+'/'+event.workbookId,404);
  assert.deepEqual((await read(other,'/v1/group-reporting')).items,[]);
  return 'rejected using a January close for February, attached the sealed $375 January company income, and confirmed another legal entity could not search for or open the workbook or its source.';
}
