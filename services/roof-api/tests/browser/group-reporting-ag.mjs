import assert from 'node:assert/strict';
import {act,base,get,openedEdition,post,sourceScope} from './group-reporting-driver.mjs';
import {balance,onFirst,proofFor,sourceRows} from './group-reporting-factory.mjs';
export async function verify(harness){
  return onFirst(harness,'D','source',async({team,extra,login,state})=>{
    await team.page.setViewportSize({width:390,height:844});
    const original=balance(extra.evidence);
    const unbalanced=structuredClone(original);unbalanced.rows[1].creditCents='724999';
    await act(team,'prepare_entity_balance',unbalanced,{status:400});
    const second=await login('second-source-preparer',{scope:sourceScope});
    const editor=team.page;
    let concurrent;
    await act(team,'prepare_entity_balance',original,{status:409,extra:async(form,field,value)=>{
      if(field.key!=='reason')return false;
      await form.getByLabel(field.label,{exact:true}).fill(value);
      concurrent=await post(second,'prepare_entity_balance',{...original,sourceReference:'Other controller independent March copy',reason:'The second controller recorded a separate March edition.'},state.source);
      return true;
    }});
    const form=editor.locator('form').filter({has:editor.getByLabel('Account code 1',{exact:true})});
    const fits=await form.evaluate(el=>el.getBoundingClientRect().right<=window.innerWidth+1);
    assert.ok(fits,'The trial balance form must fit the phone viewport');
    const approve=form.getByRole('button',{name:'Use reviewed workbook edition',exact:true});
    await approve.waitFor({state:'visible'});
    const submit=form.locator('button[type="submit"]');
    assert.equal(await submit.isDisabled(),true);
    async function checkInputs(){
      assert.equal(await form.getByLabel('Account code 1',{exact:true}).inputValue(),sourceRows[0].code);
      assert.equal(await form.getByLabel('Debit USD 1',{exact:true}).inputValue(),'7250.00');
      assert.equal(await form.getByLabel('Credit USD 2',{exact:true}).inputValue(),'7250.00');
      assert.equal(await form.getByRole('combobox',{name:'Document version',exact:true}).inputValue(),extra.evidence.versionId);
    }
    await checkInputs();
    await form.getByText('Review changes through edition '+concurrent.revision,{exact:true}).click();
    assert.match(await form.innerText(),/The second controller recorded a separate March edition/);
    assert.equal((await get(team,base+'/'+state.source.workbookId)).latest.sha256,concurrent.sha256);
    await approve.click();await checkInputs();
    const [reply]=await Promise.all([editor.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===base),submit.click()]);
    assert.equal(reply.status(),201,await reply.text());const accepted=(await reply.json()).event;
    assert.equal(accepted.revision,concurrent.revision+1);
    assert.equal(accepted.data.reason,original.reason);assert.equal(accepted.data.sourceReference,original.sourceReference);
    assert.equal(accepted.data.evidence.sha256,extra.evidence.sha256);
    assert.deepEqual(accepted.data.rows.map(x=>[x.code,x.debitCents,x.creditCents]),sourceRows.map(x=>[x.code,x.debitCents,x.creditCents]));
    const entry=await openedEdition(team,accepted);assert.match(await entry.innerText(),/7,250\.00/);
    assert.equal((await get(team,base+'/'+accepted.workbookId)).latest.sha256,accepted.sha256);
    return 'rejected a one-cent imbalance, kept both $7,250 trial balance lines and their original document through a concurrent edit, and saved them exactly once after the operator reviewed the other controller’s edition.';
  },async f=>({evidence:await proofFor(f.db,f.source)}));
}
