import assert from 'node:assert/strict';
import {act,base,editionOption,openedEdition,post} from './group-reporting-driver.mjs';
import {withGroups} from './group-reporting-seed.mjs';
export async function verify(harness){
  return withGroups(harness,'M',async({state,user,f})=>{
    const local=(await f.get(base+'/'+state.source.workbookId,'source')).json().history;
    const record=await act(user,'eliminate_reciprocal',{match:editionOption(state.match),reason:'Remove only the matched group receivable and payable.'});
    assert.equal(record.data.match.sha256,state.match.sha256);
    assert.equal(record.result.elimination.amountCents,'1000000');
    assert.deepEqual(new Set(record.result.elimination.legs.map(l=>l.groupCode+':'+l.debitCents+':'+l.creditCents)),new Set(['G-AP:1000000:0','G-AR:0:1000000']));
    const shown=await openedEdition(user,record);
    assert.match(await shown.innerText(),/10,000\.00/);
    assert.deepEqual((await f.get(base+'/'+state.source.workbookId,'source')).json().history,local);
    await post(user,'eliminate_reciprocal',record.data,record,{status:409});
    return 'removed a matched $10,000 due-to and due-from once in the group workbook and verified that the independently held subsidiary trial balance was unchanged.';
  });
}
