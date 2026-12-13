import assert from 'node:assert/strict';
import {act,editionOption,openedEdition} from './group-reporting-driver.mjs';
import {onStatements} from './group-reporting-close.mjs';
export async function verify(harness){
  return onStatements(harness,'V',async({user,state,f})=>{
    const saved=await act(user,'trace_group_account',{trial:editionOption(state.trial),accountCode:'G-REV',reason:'Trace internal income to the original parent contribution and matched elimination.'});
    const trace=saved.result.trace;
    assert.equal(trace.netDebitCents,'0');assert.equal(trace.trialSha256,state.trial.result.report.reportSha256);
    assert.ok(trace.entries.some(e=>e.layer==='source'&&e.sourceEntityId===f.admin.entityId&&e.creditCents==='1000000'));
    assert.ok(trace.entries.some(e=>e.layer==='elimination'&&e.debitCents==='1000000'));
    assert.ok(trace.sourceEditions.some(e=>e.evidenceSha256===state.parentDocument.sha256));
    const entry=await openedEdition(user,saved);assert.match(await entry.innerText(),/10,000\.00/);
    return 'traced zero net internal revenue back to the $10,000 certified parent credit, its document fingerprint, and the offsetting $10,000 group debit.';
  });
}
