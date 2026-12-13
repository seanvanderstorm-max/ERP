import assert from 'node:assert/strict';
import {act,base,read,recordedScreen} from './operating-budgets-driver.mjs';
import {actualCase} from './operating-budgets-actuals.mjs';

export async function verify(harness){
  const {session,sample}=await actualCase(harness,'CC');
  const event=await act(session,'attribute_actuals',sample);
  assert.equal(event.result.companyActualCents,'37500');
  assert.equal(event.result.allocatedCents,'25000');assert.equal(event.result.unallocatedCents,'12500');
  assert.equal(event.result.allocations.find(r=>r.department==='SERVICE').actualCents,'25000');
  await recordedScreen(session,event);
  const withdrawn=await act(session,'attribute_actuals',{...sample,distribution:[],reference:'January controller correction',
    reason:'Remove the assignment until a corrected work order identifies the department.'},{fieldInput:async(form,field)=>{
      if(field.key!=='distribution')return false;
      await form.getByRole('button',{name:'Return full amount to unassigned',exact:true}).click();
      return true;
    }});
  assert.equal(withdrawn.result.supersedes.sha256,event.sha256);
  assert.equal(withdrawn.result.allocatedCents,'0');assert.equal(withdrawn.result.unallocatedCents,'37500');
  const detail=await read(session,base+'/'+event.workbookId);
  assert.equal(detail.history.find(e=>e.sha256===event.sha256).result.unallocatedCents,'12500');
  await recordedScreen(session,withdrawn);
  return 'attributed $250 of a $375 company amount to service, kept $125 unassigned, and then withdrew the assignment, restoring the full $375 while retaining the prior split.';
}
