import assert from 'node:assert/strict';
import {seedManagement} from '../../dist/tests/helpers/fixture-management-path.js';
import {exercise} from './management-statements-team.mjs';
import {act,pin,post} from './management-statements-driver.mjs';

export async function verify(harness){
  return exercise(harness,seedManagement,async({session,action,data,event,result,events})=>{
    assert.equal(result.withdrawn.sha256,events.P9DU.sha256);
    assert.equal(result.restoredAmountCents,'0');assert.equal(result.restored,null);
    await post(session,action,data,event,409);
    const direct=await act(session,'assign_direct_costs',events.P9DU.data);
    const spread=await act(session,'allocate_shared_balance',{account:'6000',weights:pin(events.P9DY),reference:'Shared desk and office costs',reason:'Use the reviewed driver for the outstanding overhead.'});
    const back=await act(session,action,{account:'6000',allocation:pin(spread),reason:'Withdraw only the latest allocation.'},{beforeSubmit:async form=>{
      await form.getByText('The account will have $140.00 assigned and $100.00 unassigned.',{exact:false}).waitFor();
      const picker=form.getByRole('combobox',{name:'Current account allocation',exact:true});
      assert.deepEqual(await picker.locator('option').evaluateAll(nodes=>nodes.map(n=>n.value)),['',spread.sha256]);
    }});
    assert.equal(back.result.restored.sha256,direct.sha256);assert.equal(back.result.restoredAmountCents,'14000');
    return 'withdrew the exact account allocation, blocked a duplicate withdrawal, then reversed a later shared layer and recovered the preceding $140 direct allocation.';
  },async({session,action,events})=>{
    const page=session.page;
    await page.getByRole('combobox',{name:'Statement action',exact:true}).selectOption(action);
    const form=page.getByRole('form',{name:'Withdraw an account allocation entry',exact:true});
    await form.getByRole('combobox',{name:'Company income statement account',exact:true}).selectOption('6000');
    await form.getByText('Withdrawing this first allocation leaves the full sealed balance of $240.00 unassigned.',{exact:true}).waitFor();
    assert.deepEqual(await form.getByRole('combobox',{name:'Current account allocation',exact:true}).locator('option').evaluateAll(nodes=>nodes.map(n=>n.value)),['',events.P9DU.sha256]);
  });
}
