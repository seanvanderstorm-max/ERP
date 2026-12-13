import assert from 'node:assert/strict';
import {act,base,get,openedEdition,sourceScope} from './group-reporting-driver.mjs';
import {onFirst} from './group-reporting-factory.mjs';
export async function verify(harness){
  return onFirst(harness,'E','group',async({team})=>{
    const input={entityId:sourceScope.entityId,localCode:'BANK01',groupCode:'1000',reason:'Map the subsidiary operating account to the group cash asset.'};
    const accepted=await act(team,'map_source_account',input);
    assert.equal(accepted.data.entityId,sourceScope.entityId);assert.equal(accepted.data.localCode,'BANK01');assert.equal(accepted.data.groupCode,'1000');
    await openedEdition(team,accepted);
    await act(team,'map_source_account',input,{status:409});
    assert.equal((await get(team,base+'/'+accepted.workbookId)).latest.sha256,accepted.sha256);
    return 'mapped the subsidiary bank account to group asset 1000 and rejected a duplicate mapping while retaining the specific source entity.';
  });
}
