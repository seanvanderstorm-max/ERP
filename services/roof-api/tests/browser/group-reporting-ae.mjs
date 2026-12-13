import assert from 'node:assert/strict';
import {act,base,get,openedEdition} from './group-reporting-driver.mjs';
import {account,onFirst} from './group-reporting-factory.mjs';
export async function verify(harness){
  return onFirst(harness,'D','group',async({team})=>{
    const saved=await act(team,'define_group_account',account);
    assert.equal(saved.data.code,'1000');assert.equal(saved.data.classification,'asset');
    await openedEdition(team,saved);
    await act(team,'define_group_account',{...account,label:'Conflicting account name',classification:'income'},{status:409});
    const latest=await get(team,base+'/'+saved.workbookId);assert.equal(latest.latest.sha256,saved.sha256);
    return 'classified the group operating-bank account as an asset and rejected a second income account with the same code without changing the accepted chart edition.';
  });
}
