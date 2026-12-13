import assert from 'node:assert/strict';
import {act,base,openedEdition,pin} from './group-reporting-driver.mjs';
import {withGroups} from './group-reporting-seed.mjs';
export async function verify(harness){
  return withGroups(harness,'L',async({state,user,extra})=>{
    const report=await act(user,'review_mismatches',{reason:'Trace the one-cent difference and the mismatched service dates.'});
    assert.equal(report.result.count,1);const issue=report.result.rows[0];
    assert.equal(issue.reference,'IC-10000');assert.equal(issue.sellerCents,'1000000');assert.equal(issue.buyerCents,'999999');
    assert.ok(issue.issues.includes('amount_mismatch'));assert.ok(issue.issues.includes('service_date_mismatch'));
    const hashes=[issue.source.sha256,issue.peer.sha256];assert.ok(hashes.includes(state.sellerMessage.sha256));assert.ok(hashes.includes(extra.message.sha256));
    const entry=await openedEdition(user,report);assert.match(await entry.innerText(),/9,999\.99/);
    return 'identified the $10,000 seller amount versus the buyer’s corrected $9,999.99, flagged the different service dates, and linked both exceptions to the original signed entity declarations.';
  },{prepare:async(f,s)=>{
    const revision=await f.saveGroup('declare_intercompany',{...s.buyer.data,amountCents:'999999',date:'2026-03-11',supersedes:pin(s.buyer),reason:'The subsidiary corrected the service date and reported one cent less.'},s.source,'source');
    const message=(await f.get(base+'/inbox')).json().items.find(x=>x.sourceEvent.sha256===revision.sha256);return {message};
  }});
}
