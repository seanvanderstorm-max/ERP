import assert from 'node:assert/strict';
import {act,base,editionOption,get,openedEdition,post} from './group-reporting-driver.mjs';
import {withGroups} from './group-reporting-seed.mjs';
export async function verify(harness){
  return withGroups(harness,'L',async({state,user})=>{
    const input={seller:editionOption(state.sellerMessage),buyer:editionOption(state.buyerMessage),reason:'Both parties declared the same $10,000 installation on March 10.'};
    const matched=await act(user,'match_reciprocal',input);
    assert.equal(matched.data.seller.sha256,state.sellerMessage.sha256);assert.equal(matched.data.buyer.sha256,state.buyerMessage.sha256);
    await openedEdition(user,matched);await post(user,'match_reciprocal',matched.data,matched,{status:409});
    assert.equal((await get(user,base+'/'+matched.workbookId)).latest.sha256,matched.sha256);
    return 'paired the independently declared seller and buyer editions for one $10,000 service and rejected matching either side a second time.';
  });
}
