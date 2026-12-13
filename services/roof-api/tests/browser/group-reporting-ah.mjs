import assert from 'node:assert/strict';
import {act,base,choose,editionOption,get,openedEdition,post,sourceScope} from './group-reporting-driver.mjs';
import {balance,onFirst,proofFor} from './group-reporting-factory.mjs';
export async function verify(harness){
  return onFirst(harness,'D','source',async({team,state,extra,login})=>{
    const draft=await post(team,'prepare_entity_balance',balance(extra.evidence),state.source);
    await team.page.getByRole('button',{name:'Refresh reporting'}).click();
    await choose(team,draft.workbookId);
    const input={balance:editionOption(draft),reason:'Checked both $7,250 sides against the retained March source report.'};
    await act(team,'certify_entity_balance',input,{status:409});
    const independent=await login('source-reviewer',{scope:sourceScope});await choose(independent,draft.workbookId);
    const accepted=await act(independent,'certify_entity_balance',input);
    assert.notEqual(accepted.actor,draft.actor);assert.equal(accepted.data.balance.sha256,draft.sha256);
    await openedEdition(independent,accepted);
    assert.equal((await get(independent,base+'/'+accepted.workbookId)).latest.sha256,accepted.sha256);
    return 'rejected the balance preparer’s own certification and let a different subsidiary controller certify the exact two-sided $7,250 edition.';
  },async f=>({evidence:await proofFor(f.db,f.source)}));
}
