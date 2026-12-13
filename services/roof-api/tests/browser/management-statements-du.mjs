import assert from 'node:assert/strict';
import {seedManagement} from '../../dist/tests/helpers/fixture-management-path.js';
import {exercise} from './management-statements-team.mjs';
import {act,post} from './management-statements-driver.mjs';

export async function verify(harness){
  return exercise(harness,seedManagement,async({session,event,result,detail,action,data})=>{
    const amount=result.accountAllocation;
    assert.equal(amount.companyCents,'24000');assert.equal(amount.allocatedCents,'14000');assert.equal(amount.unassignedCents,'10000');
    assert.deepEqual(amount.slices.map(r=>r.amountCents),['8000','6000']);assert.equal(amount.seal.sha256,detail.workbook.close.seal.sha256);
    await post(session,action,{...data,allocations:[{center:'INSTALL',amountCents:'24001'}]},event,409);
    const zero=await act(session,action,{account:'6100',allocations:[],zeroActivity:'confirmed_no_gross_activity',reference:'February zero-activity account check',reason:'Attest supported absence of work in this separate example.'},{beforeSubmit:async form=>{
      assert.equal(await form.getByLabel('Amount (USD) 1',{exact:true}).count(),0);
    }});
    assert.equal(zero.result.accountAllocation.method,'documented_zero');assert.equal(zero.result.accountAllocation.allocatedCents,'0');
    const replace=await act(session,action,{...data,allocations:[{center:'INSTALL',amountCents:'12000'}]}, {beforeSubmit:async form=>{
      await form.getByText('Edition '+event.revision+' assigns $140.00 and leaves $100.00 unassigned. Saving these entries replaces that allocation.',{exact:true}).waitFor();
    }});
    assert.equal(replace.result.accountAllocation.allocatedCents,'12000');
    assert.equal(replace.result.accountAllocation.unassignedCents,'12000');
    return 'directly assigned $80 and $60 of the $240 office expense, retained the $100 remainder, blocked a one-cent over-allocation and separately recorded documented zero activity.';
  });
}
