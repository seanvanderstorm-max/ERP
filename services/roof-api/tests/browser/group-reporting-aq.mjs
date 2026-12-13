import assert from 'node:assert/strict';
import {groupDocument} from '../../dist/tests/helpers/fixture-group-doc.js';
import {act,base,choose,editionOption,get,openedEdition,pin,post,sourceScope} from './group-reporting-driver.mjs';
import {withGroups} from './group-reporting-seed.mjs';
export async function verify(harness){
  return withGroups(harness,'P',async({state,user,f,extra,login})=>{
    const shared={reference:'IC-10000',settledOn:'2026-03-16',amountCents:'250000',sourceReference:'MARCH-WIRE-11',reason:'Match the separately retained wire confirmations.'};
    const parent=await act(user,'record_settlement',{...shared,peerEntityId:f.source.entityId,side:'seller',evidence:extra.parentDoc});
    const review=async reason=>(await act(user,'review_settlement_reconciliation',{match:editionOption(state.match),reason})).result;
    const one=await review('Check the parent report before the subsidiary confirms the same transfer.');
    assert.equal(one.ready,false);assert.equal(one.settledCents,'0');assert.equal(one.remainingCents,'1000000');
    assert.ok(one.issues.some(i=>i.code==='settlement_counterparty'));
    const peer=await login('paying-controller',{scope:sourceScope});await choose(peer,state.source.workbookId);
    const source=await act(peer,'record_settlement',{...shared,peerEntityId:f.admin.entityId,side:'buyer',evidence:extra.sourceDoc});
    for(const e of [parent,source])assert.deepEqual([e.result.settledCents,e.result.remainingCents,e.result.grossActivityCents],['250000','750000','1000000']);
    const visible=await openedEdition(peer,source);assert.match(await visible.innerText(),/7,500\.00/);
    const received=(await get(user,base+'/inbox')).items.filter(m=>m.kind==='settlement_assertion');
    assert.equal(received.length,2);assert.notEqual(extra.parentDoc.sha256,extra.sourceDoc.sha256);
    const paired=await review('Compare both transfer reports and check the local balance editions separately.');
    assert.equal(paired.matched.length,1);assert.equal(paired.settledCents,'250000');assert.equal(paired.remainingCents,'750000');
    assert.equal(paired.grossCents,'1000000');assert.ok(paired.issues.some(i=>i.code==='settlement_source_balances'));
    assert.deepEqual(new Set(paired.sourceEditions.map(s=>s.entityId)),new Set([f.admin.entityId,f.source.entityId]));
    await post(peer,'record_settlement',{...shared,peerEntityId:f.admin.entityId,side:'buyer',evidence:extra.sourceDoc},source,{status:409});
    const correction={...shared,amountCents:'200000',reason:'The amended bank confirmation shows $2,000 actually cleared.'};
    const revised=await act(user,'record_settlement',{...correction,peerEntityId:f.source.entityId,side:'seller',evidence:extra.parentCorrection,supersedes:editionOption(parent)});
    await post(user,'record_settlement',{...correction,peerEntityId:f.source.entityId,side:'seller',evidence:extra.parentCorrection,supersedes:pin(parent)},revised,{status:409});
    const revisedPeer=await act(peer,'record_settlement',{...correction,peerEntityId:f.admin.entityId,side:'buyer',evidence:extra.sourceCorrection,supersedes:editionOption(source)});
    for(const changed of [revised,revisedPeer])assert.deepEqual([changed.result.settledCents,changed.result.remainingCents,changed.result.grossActivityCents],['200000','800000','1000000']);
    assert.equal(revisedPeer.data.supersedes.sha256,source.sha256);
    const reduced=await review('Confirm the independently amended amount and the remaining gross obligation.');
    assert.deepEqual([reduced.settledCents,reduced.remainingCents,reduced.grossCents],['200000','800000','1000000']);
    const why='Bank subsequently reversed this transfer.';
    await post(peer,'withdraw_intercompany',{declaration:pin(state.buyer),reason:why},revisedPeer,{status:409});
    const reversals=[];
    for(const [session,edition,evidence] of [[user,revised,extra.parentReversal],[peer,revisedPeer,extra.sourceReversal]]){
      const returned=await act(session,'withdraw_settlement',{settlement:editionOption(edition),evidence,reason:why});
      assert.equal(returned.result.state,'withdrawn');assert.equal(returned.result.evidenceSha256,evidence.sha256);
      assert.equal(returned.data.settlement.sha256,edition.sha256);
      reversals.push(returned);
    }
    const receivedReturns=(await get(user,base+'/inbox')).items.filter(m=>m.kind==='settlement_withdrawal');
    assert.deepEqual(new Set(receivedReturns.map(m=>m.sourceEvent.sha256)),new Set(reversals.map(e=>e.sha256)));
    const reversed=await review('Review the two subsequent bank reversal confirmations.');
    assert.equal(reversed.settledCents,'0');assert.equal(reversed.remainingCents,'1000000');assert.equal(reversed.ready,false);
    await user.page.getByRole('heading',{name:'Reconciled intercompany settlements',exact:true}).waitFor();
    return 'distinguished a single declaration from two confirmed $2,500 payments, found stale source books, corrected the confirmed transfer to $2,000 and reconciled documented bank reversals to the original $10,000 service.';
  },{prepare:async(f)=>({parentDoc:await groupDocument(f.db.pool,f.admin,'incoming-transfer','day,bank_direction,cents\n2026-03-16,in,250000'),
    sourceDoc:await groupDocument(f.db.pool,f.source,'outgoing-transfer','day,bank_direction,cents\n2026-03-16,out,250000'),
    parentCorrection:await groupDocument(f.db.pool,f.admin,'revised-incoming','day,bank_direction,cents\n2026-03-16,in,200000'),
    sourceCorrection:await groupDocument(f.db.pool,f.source,'revised-outgoing','day,bank_direction,cents\n2026-03-16,out,200000'),
    parentReversal:await groupDocument(f.db.pool,f.admin,'incoming-reversal','wire,cents,action\nMARCH-WIRE-11,200000,reverse-receipt'),
    sourceReversal:await groupDocument(f.db.pool,f.source,'outgoing-reversal','wire,cents,action\nMARCH-WIRE-11,200000,reverse-payment')})});
}
