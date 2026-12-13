import test from 'node:test';
import assert from 'node:assert/strict';
import {allocationDraft,allocationRequest,validAllocationEvent,validAllocationReport} from '../src/lib/carrier-line-allocations.mjs';
const sha='a'.repeat(64),d={id:'decision',revision:2,sha256:sha,decision:'partial_approval',sourceReference:'Carrier letter',
  determinationDate:'2026-11-15',requestedCents:'10000',approvedCents:'6000'};
const a={linkId:'a',code:'RIDGE',description:'Ridge cap',requestedCents:'8000'},
  rem={linkId:null,code:null,description:'Manual amount',requestedCents:'2000'};
const report={determination:d,currentDetermination:true,revision:0,sha256:null,latest:null,coverageStatus:'unlinked_remainder',candidates:[a,rem]};
const draft=(r=report)=>{const form=allocationDraft(r);form.note='Evidence on carrier letter';
  Object.assign(form.lines[0],{approvedCents:'60',deniedCents:'10',unresolvedCents:'10'});
  Object.assign(form.lines[1],{approvedCents:'',deniedCents:'',unresolvedCents:'20'});return form;};
test('explicit partial decisions reconcile line portions and aggregate to the cent including a manual remainder',()=>{
  assert.equal(validAllocationReport(report,d),true);
  const form=draft(),req=allocationRequest(report,form);
  assert.deepEqual(req.lines[1],{linkId:null,code:null,approvedCents:'0',deniedCents:'0',unresolvedCents:'2000'});
  form.lines[0].approvedCents='59.99';assert.throws(()=>allocationRequest(report,form),/must add up/);
  form.lines[0].deniedCents='10.01';assert.throws(()=>allocationRequest(report,form),/carrier determination/);
});
test('handles overcoverage without apportioning automatically and checks stored face and allocated amounts',()=>{
  const over={...report,coverageStatus:'over_requested',candidates:[{...a,requestedCents:'12000'},{...rem,code:'FLASH',linkId:'b'}]};
  const req=allocationRequest(over,draft(over));
  const event={id:'e',revision:1,sha256:sha,determinationId:d.id,determinationRevision:d.revision,determinationSha256:sha,
    note:'Evidence',actor:'manager',createdAt:'2026-11-20T00:00:00Z',
    lines:req.lines.map((line,i)=>({...line,sourceCents:over.candidates[i].requestedCents,requestedCents:i?'2000':'8000'})),
    totals:{requestedCents:'10000',approvedCents:'6000',deniedCents:'1000',unresolvedCents:'3000'}};
  assert.equal(validAllocationEvent(event,over),true);
  assert.equal(validAllocationEvent({...event,lines:[{...event.lines[0],sourceCents:'8000'},event.lines[1]]},over),false);
  assert.equal(validAllocationReport({...over,revision:1,sha256:sha,latest:event},d),true);
  assert.equal(validAllocationReport({...over,candidates:[over.candidates[1],over.candidates[1]]},d),false);
});
test('a denial cannot carry an unresolved amount simply because no approval was recorded',()=>{
  const denied={...report,determination:{...d,decision:'denial',approvedCents:'0'}},form=draft(denied);
  Object.assign(form.lines[0],{approvedCents:'',deniedCents:'80',unresolvedCents:''});
  assert.throws(()=>allocationRequest(denied,form),/denied determination/);
  Object.assign(form.lines[1],{deniedCents:'20',unresolvedCents:''});assert.ok(allocationRequest(denied,form));
});
