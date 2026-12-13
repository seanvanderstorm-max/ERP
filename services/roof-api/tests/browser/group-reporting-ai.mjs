import assert from 'node:assert/strict';
import {act,base,editionOption,get,openedEdition,otherScope,pin} from './group-reporting-driver.mjs';
import {balance,onFirst,proofFor} from './group-reporting-factory.mjs';
export async function verify(harness){
  return onFirst(harness,'D','source',async({team,db,login,extra})=>{
    const head=await act(team,'share_entity_balance',{certification:editionOption(extra.cert),reason:'Authorize this certified balance only for the reporting parent.'});
    assert.equal(head.data.certification.sha256,extra.cert.sha256);await openedEdition(team,head);
    const parent=await login('recipient'),inbox=(await get(parent,base+'/inbox')).items;
    assert.ok(inbox.some(x=>x.sourceEvent.sha256===head.sha256&&x.toEntityId===parent.ctx.entityId));
    const outsider=await login('unrelated',{scope:await otherScope(db)});
    assert.deepEqual((await get(outsider,base+'/inbox')).items,[]);
    return 'released one independently certified subsidiary balance to the addressed parent and confirmed the release was absent from an unrelated company’s inbox.';
  },async(f,state)=>{
    const draft=await f.saveGroup('prepare_entity_balance',balance(await proofFor(f.db,f.source)),state.source,'source');
    const cert=await f.saveGroup('certify_entity_balance',{balance:pin(draft),reason:'Independent trial-balance check.'},draft,'sourceReviewer');
    state.source=cert;return {cert};
  });
}
