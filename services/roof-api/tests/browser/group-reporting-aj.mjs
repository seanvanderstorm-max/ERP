import assert from 'node:assert/strict';
import {act,base,editionOption,get,invitation,openedEdition,period,pin,post,sourceScope} from './group-reporting-driver.mjs';
import {withGroups} from './group-reporting-seed.mjs';
export async function verify(harness){
  return withGroups(harness,'H',async({f,state,user,login})=>{
    const missing=await act(user,'check_completeness',{reason:'Identify reporting companies still owing their released balance.'});
    assert.equal(missing.result.ready,false);assert.equal(missing.result.expectedCount,2);assert.equal(missing.result.receivedCount,0);
    assert.deepEqual(new Set(missing.result.issues.filter(i=>i.code==='missing_balance').map(i=>i.entityId)),new Set([f.admin.entityId,f.source.entityId]));
    await f.saveGroup('share_entity_balance',{certification:pin(state.parentCert),reason:'Release the parent report.'},missing);
    await f.saveGroup('share_entity_balance',{certification:pin(state.sourceCert),reason:'Release the subsidiary report.'},state.source,'source');
    await user.page.getByRole('button',{name:'Refresh reporting',exact:true}).click();
    const complete=await act(user,'check_completeness',{reason:'Matched both released packages to their period, entity and crosswalk.'});
    assert.equal(complete.result.ready,true);assert.equal(complete.result.receivedCount,2);
    assert.deepEqual(complete.result.issues,[]);assert.notEqual(complete.result.coverageSha256,missing.result.coverageSha256);
    await openedEdition(user,complete);
    const fresh=await act(user,'create_group',{...period,title:'Correct the subsidiary legal name before release'});
    const sent=await act(user,'invite_entity',{...invitation,legalName:'Draft name subject to correction'});
    const subsidiary=await login('addressee-controller',{scope:sourceScope});
    const notice=(await get(subsidiary,base+'/inbox')).items.find(e=>e.kind==='invitation'&&e.fromWorkbookId===fresh.workbookId);
    assert.ok(notice);
    await act(user,'withdraw_invitation',{invitation:editionOption(sent),reason:'Subsidiary legal name was incorrect.'});
    await post(subsidiary,'accept_group_invitation',{invitation:{id:notice.id,sha256:notice.sha256},reason:'Original invitation was withdrawn.'},null,{status:409});
    const revisedCoverage=await act(user,'check_completeness',{reason:'Review coverage after the draft invitation was withdrawn.'});
    assert.equal(revisedCoverage.result.expectedCount,1);
    const correction=await act(user,'invite_entity',{...invitation,legalName:'Corrected Texas subsidiary'});
    const replacement=(await get(subsidiary,base+'/inbox')).items.find(e=>e.sourceEvent.sha256===correction.sha256);
    assert.ok(replacement);
    const accepted=await act(subsidiary,'accept_group_invitation',{invitation:editionOption(replacement),reason:'Accepted corrected legal name.'},{channel:'Inbox action'});
    assert.equal(accepted.result.set.legalName,'Corrected Texas subsidiary');
    return 'identified two missing source packages, confirmed complete independently certified coverage, and verified that a withdrawn invitation could only be replaced by a separately accepted, corrected invitation.';
  });
}
