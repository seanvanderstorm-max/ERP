import assert from 'node:assert/strict';
import {act,base,editionOption,openedEdition,post} from './group-reporting-driver.mjs';
import {withGroups} from './group-reporting-seed.mjs';
export async function verify(harness){
  return withGroups(harness,'O',async({state,user,f})=>{
    const local=(await f.get(base+'/'+state.source.workbookId,'source')).json().history;
    const result=await act(user,'eliminate_service',{match:editionOption(state.match),reason:'Remove gross internal service income and expense separately from the outstanding balance.'});
    assert.equal(result.data.match.sha256,state.match.sha256);
    assert.equal(result.result.elimination.amountCents,'1000000');
    assert.deepEqual(new Set(result.result.elimination.legs.map(l=>l.groupCode+':'+l.debitCents+':'+l.creditCents)),new Set(['G-REV:1000000:0','G-EXP:0:1000000']));
    const visible=await openedEdition(user,result);assert.match(await visible.innerText(),/10,000\.00/);
    assert.deepEqual((await f.get(base+'/'+state.source.workbookId,'source')).json().history,local);
    await post(user,'eliminate_service',result.data,result,{status:409});
    return 'removed the matched $10,000 internal service activity separately from the reciprocal balance entry, refused a duplicate elimination, and preserved the subsidiary’s original expense.';
  });
}
