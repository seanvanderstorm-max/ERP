import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {financeManifest} from '../src/finance/manifest.js';
import {billingLine} from './helpers/wip-billing-reconciliation.js';
import {closeAction,closeCmd,closeFixture} from './helpers/wip-close.js';
import {saveRollforward,twoPeriodFixture} from './helpers/wip-rollforward.js';
import {wipSaved} from './helpers/wip-workpaper.js';
test('independent close and subsequent reopening preserve original open items, actual control, complete identifiable source amounts and correction lineage across a corrected successor',async()=>{
  const f=await closeFixture();try{
    const s=await f.closeState(),p=await f.prepareClose();assert.equal(s.candidate.controlStatus,'accepted');assert.equal(s.candidate.figures.openDifferenceCents,'1537');assert.equal(p.candidate.openItems[0].sha256,f.item.sha256);
    assert.equal((await f.post(f.Z,closeAction('review_close',await f.closeState(),p))).statusCode,409);const frozen=await f.decideClose('review_close',p);
    assert.equal((await f.closeState()).canPrepare,false);
    await f.resolveItem(f.item,f.cutoff);assert.equal((await f.closeState()).candidate.openItems.length,0);assert.equal((await f.closeState()).frozen.candidate.openItems.length,1);
    const ask=await f.decideClose('request_reopen',frozen);assert.equal((await f.post(f.Z,closeAction('review_reopen',await f.closeState(),ask))).statusCode,409);
    const reopened=await f.decideClose('review_reopen',ask);assert.equal((await f.closeState()).frozen.sha256,frozen.sha256);assert.equal((await f.closeState()).status,'reopened');
    const prep=await f.prepareClose();assert.equal(prep.priorClose.sha256,frozen.sha256);assert.equal(prep.reopen.sha256,reopened.sha256);
    const k=randomUUID(),cmd=closeAction('review_close',await f.closeState(),prep),next=wipSaved(await f.post(f.Z,cmd,k,'reviewer'));assert.deepEqual((await f.post(f.Z,cmd,k,'reviewer')).json().event,next);
    assert.equal(next.candidate.figures.openDifferenceCents,'0');assert.equal(next.candidate.figures.differenceCents,'1537');assert.equal(next.candidate.figures.positionCents,'-300000');assert.deepEqual((await f.get(f.Z+'/revisions/2')).json().event,frozen);
    assert.equal((await financeManifest(f.db.pool,f.writer)).wipCutoffCloseEvents?.length,6);
  }finally{await f.close();}
});
test('a later period continues to open from the prior independently frozen position while mutable sources change, through approved reopening, until its independently accepted corrected close',async()=>{
  const f=await twoPeriodFixture();try{
    const R=f.P+'/rollforward',Z=f.P+'/close',state=async()=>(await f.get(Z)).json();wipSaved(await f.post(R,saveRollforward((await f.get(R)).json())));
    const p=wipSaved(await f.post(Z,closeCmd(await state()))),original=wipSaved(await f.post(Z,closeAction('review_close',await state(),p),randomUUID(),'reviewer'));
    assert.equal(original.candidate.controlStatus,'missing');assert.equal(original.candidate.figures.externalControlCents,null);const prior=wipSaved(await f.post(f.R,saveRollforward(await f.getRoll())));
    await f.recordBill(billingLine({kind:'credit',documentKey:'OCT-FROZEN-C',grossCents:'-100000',retainedCents:'-10000'}));wipSaved(await f.post(f.billingPath,f.saveBills(await f.billingState())));const replacement=await f.decidePosition(await f.preparePosition());
    wipSaved(await f.post(R,saveRollforward((await f.get(R)).json())));assert.equal((await f.getRoll()).candidate.opening.position.sha256,original.candidate.position.sha256);
    const ask=wipSaved(await f.post(Z,closeAction('request_reopen',await state(),original)));wipSaved(await f.post(Z,closeAction('review_reopen',await state(),ask),randomUUID(),'reviewer'));
    assert.equal((await f.getRoll()).candidate.opening.position.sha256,f.earlier.sha256);
    const corrected=wipSaved(await f.post(Z,closeCmd(await state())));wipSaved(await f.post(Z,closeAction('review_close',await state(),corrected),randomUUID(),'reviewer'));
    assert.equal((await f.getRoll()).candidate.opening.position.sha256,replacement.sha256);assert.deepEqual((await f.get(f.R+'/revisions/1')).json().event,prior);
    assert.deepEqual((await f.get(Z+'/revisions/2')).json().event,original);
  }finally{await f.close();}
});
