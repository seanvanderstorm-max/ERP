import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reconcileDeclaredSupplementChanges as reconcile} from '../src/lib/insurance-supplement-reconciliation.mjs';

const input=()=>({currency:'USD',pairing:'operator_declared',supplementSource:'claim revision 4',contractSource:'contract revision 2',supplements:[{id:'supp-1',requestedCents:'400000',responseStatus:'pending',responseCents:null,evidenceReference:'supplement copy'}],changes:[{id:'change-1',declaredStatus:'draft',amountCents:'400000',evidenceReference:'change draft'}],pairs:[{supplementId:'supp-1',changeId:'change-1'}]});
test('pending supplement and draft contract are unresolved, never automatically posted',()=>{
 const r=reconcile(input());
 assert.deepEqual(r.comparisons[0].flags,['insurer_response_unresolved','contract_change_authority_unresolved']);
 assert.equal(r.sourceAuthority,'caller_declared_unverified');assert.equal(r.legalAuthority,'not_evaluated');
 assert.equal(r.financialEffect,'none');assert.equal(r.invoiceCreated,false);assert.equal(r.contractChangeCreated,false);assert.equal(r.revenueRecognized,false);
});
test('a partial response is compared with, but does not authorize, a declared signed change',()=>{
 const v=input();v.supplements[0].responseStatus='partially_approved';v.supplements[0].responseCents='250000';v.changes[0].declaredStatus='signed';
 const r=reconcile(v);assert.deepEqual(r.comparisons[0].flags,['response_and_change_amount_differ','contract_change_authority_unresolved']);
 assert.equal(r.comparisons[0].supplement.evidenceReference,'supplement copy');assert.equal(r.comparisons[0].change.evidenceReference,'change draft');assert.equal(r.legalAuthority,'not_evaluated');
});
test('reports unmatched records and flags inconsistent denied or above-request declarations',()=>{
 const v=input();v.supplements[0].responseStatus='denied';v.supplements[0].responseCents='500000';v.pairs=[];
 assert.equal(reconcile(v).unpairedSupplements.length,1);assert.equal(reconcile(v).unpairedChanges.length,1);
 v.pairs=[{supplementId:'supp-1',changeId:'change-1'}];const flags=reconcile(v).comparisons[0].flags;
 assert.ok(flags.includes('response_exceeds_request_review'));assert.ok(flags.includes('denied_response_amount_review'));assert.ok(flags.includes('denied_response_requires_review'));
});
test('rejects duplicate pairings, dangling references, malformed cents, and ambiguous responses',()=>{
 for(const mutate of [v=>v.pairs.push({...v.pairs[0]}),v=>v.pairs[0].changeId='missing',v=>v.supplements[0].requestedCents='04',v=>v.supplements[0].responseCents='0',v=>v.changes.push({...v.changes[0]}),v=>v.currency='EUR',v=>v.changes[0].amountCents='-1',v=>v.supplements[0].extra=true]){
  const v=input();mutate(v);assert.throws(()=>reconcile(v));
 }
});
test('supports large exact cent values and leaves source input untouched',()=>{
 const v=input();v.supplements[0].requestedCents='999999999999999';v.supplements[0].responseStatus='approved';v.supplements[0].responseCents='999999999999999';v.changes[0].amountCents='999999999999998';const copy=structuredClone(v);
 assert.ok(reconcile(v).comparisons[0].flags.includes('response_and_change_amount_differ'));assert.deepEqual(v,copy);
});
test('flags status and amount contradictions without inferring a correction',()=>{
 for(const [status,response] of [['approved','250000'],['approved','0'],['partially_approved','400000'],['partially_approved','0'],['partially_approved','500000']]){
  const v=input();v.supplements[0].responseStatus=status;v.supplements[0].responseCents=response;v.changes[0].declaredStatus='signed';v.changes[0].amountCents=response;
  const result=reconcile(v).comparisons[0];assert.ok(result.flags.includes('response_status_amount_review'));assert.ok(result.flags.includes('contract_change_authority_unresolved'));assert.equal(result.supplement.responseCents,response);
 }
 const v=input();v.supplements[0].responseStatus='approved';v.supplements[0].responseCents='400000';v.changes[0].declaredStatus='signed';
 assert.deepEqual(reconcile(v).comparisons[0].flags,['contract_change_authority_unresolved']);
});
test('zero requested amounts are surfaced even when response and change are zero',()=>{
 for(const [status,response] of [['pending',null],['approved','0'],['partially_approved','0'],['denied','0']]){
  const v=input();v.supplements[0].requestedCents='0';v.supplements[0].responseStatus=status;v.supplements[0].responseCents=response;v.changes[0].declaredStatus='signed';v.changes[0].amountCents='0';
  const flags=reconcile(v).comparisons[0].flags;assert.ok(flags.includes('zero_requested_amount_review'));assert.ok(flags.includes('contract_change_authority_unresolved'));
 }
});
