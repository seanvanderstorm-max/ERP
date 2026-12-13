import assert from 'node:assert/strict';
import {act,base,editionOption,get,openedEdition,pin,post} from './group-reporting-driver.mjs';
import {withGroups} from './group-reporting-seed.mjs';
export async function verify(harness){
  return withGroups(harness,'K',async({f,state,user})=>{
    const data={peerEntityId:f.admin.entityId,reference:'IC-10000',side:'buyer',amountCents:'1000000',positionCode:'S-AP',activityCode:'S-SVC',date:'2026-03-10',reason:'Subsidiary records the March installation it purchased.'};
    const asserted=await act(user,'declare_intercompany',data);assert.equal(asserted.data.amountCents,'1000000');
    assert.equal(asserted.entityId,f.source.entityId);assert.equal(asserted.data.peerEntityId,f.admin.entityId);await openedEdition(user,asserted);
    const messages=(await f.get(base+'/inbox')).json().items;assert.ok(messages.some(m=>m.kind==='intercompany_assertion'&&m.sourceEvent.sha256===asserted.sha256));
    const detail=await get(user,base+'/'+state.source.workbookId);assert.equal(detail.latest.sha256,asserted.sha256);
    const withdrawn=await act(user,'withdraw_intercompany',{declaration:editionOption(asserted),reason:'Original work order reference was copied incorrectly.'});
    assert.equal(withdrawn.result.state,'withdrawn');
    await post(user,'withdraw_intercompany',{declaration:pin(asserted),reason:'Duplicate withdrawal attempt.'},withdrawn,{status:409});
    const replaced=await act(user,'declare_intercompany',{...data,reference:'IC-10000-REVISED',replacesWithdrawal:editionOption(withdrawn),reason:'Reattribute the same documented job under its actual work order.'});
    assert.equal(replaced.result.amountCents,asserted.result.amountCents);
    assert.equal(replaced.data.replacesWithdrawal.sha256,withdrawn.sha256);
    const audit=(await f.get(base+'/inbox')).json().items;
    assert.ok(audit.some(m=>m.kind==='intercompany_withdrawal'&&m.payload.declaration.sha256===asserted.sha256));
    assert.ok(audit.some(m=>m.kind==='intercompany_assertion'&&m.sourceEvent.sha256===replaced.sha256));
    return 'recorded a $10,000 subsidiary declaration and separately addressed the parent, then withdrew the erroneous work order reference exactly once before attributing the same service to its corrected reference.';
  },{entity:'source'});
}
