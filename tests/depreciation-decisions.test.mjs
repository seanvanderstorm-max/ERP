import test from 'node:test';
import assert from 'node:assert/strict';
import {carrierDecisionCommand,validDecisionState,verifyDecisionEvents} from '../src/lib/depreciation-decisions.mjs';
const pin=n=>({id:'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),revision:n,sha256:n.toString(16).padStart(64,'0')});
const actor='Collector',createdAt='2026-11-21T16:00:00Z',evidence={kind:'external_reference',reference:'Determination page 3',sha256:null};
const f={filingId:pin(9).id,packetVersion:1,event:pin(9),status:'recorded',filedDate:'2026-11-19',totalRequestedCents:'100000'};
const filing2={...f,filingId:pin(15).id,event:pin(15),packetVersion:2,totalRequestedCents:'90000'};
const row=(f,approvedCents,deniedCents)=>({filingId:f.filingId,filing:f.event,packetVersion:f.packetVersion,requestedCents:f.totalRequestedCents,approvedCents,deniedCents,
  outstandingCents:String(BigInt(f.totalRequestedCents)-BigInt(approvedCents)-BigInt(deniedCents))});
const data={decisionId:pin(10).id,filingId:f.filingId,filing:f.event,packetVersion:1,carrierReference:'Notice 1',decisionDate:'2026-11-20',
  approvedCents:'30000',approvedReason:'Verified roof',deniedCents:'5000',deniedReason:'Excluded by carrier',evidence};
const observed={...pin(10),actor,createdAt,action:'record_carrier_decision',data},decision={...data,event:pin(10),actor,createdAt,status:'recorded',voided:null};
const current=row(filing2,'0','0'),state={items:[decision],byFiling:[row(f,'30000','5000'),current],current},filings={items:[f,filing2],current:filing2};
test('independent carrier portions reconcile only to their own filed edition',()=>{
  assert.ok(validDecisionState(state,filings));assert.ok(verifyDecisionEvents(state,filings,[observed]));
  assert.equal(validDecisionState({...state,current:state.byFiling[0]},filings),false);
  assert.equal(validDecisionState({...state,byFiling:[{...state.byFiling[0],outstandingCents:'70000'},current]},filings),false);
});
test('voiding restores only this decision’s amounts and preserves its reasons',()=>{
  const d={decisionId:observed.id,decisionSha256:observed.sha256,reason:'Carrier corrected amount',sourceReference:'Supervisor letter'};
  const v={...pin(12),actor,createdAt,action:'void_carrier_decision',data:d},corrected={...decision,status:'voided',voided:{event:pin(12),actor,createdAt,reason:d.reason,sourceReference:d.sourceReference}};
  const after={items:[corrected],byFiling:[row(f,'0','0'),current],current};
  assert.ok(verifyDecisionEvents(after,filings,[observed,v]));assert.equal(verifyDecisionEvents(after,filings,[observed,{...v,data:{...d,decisionSha256:pin(6).sha256}}]),false);
});
test('partial, denied-only, over-limit and unsourced decisions retain explicit semantics',()=>{
  const report={filings,carrierDecisions:state,canManageDecisions:true,revision:15,sha256:pin(15).sha256};
  const form={action:'record_carrier_decision',filingId:f.filingId,filingSha256:f.event.sha256,decisionDate:'2026-11-21',carrierReference:'Notice 2',
    approved:'',approvedReason:'',denied:'50.01',deniedReason:'Carrier excluded trim',evidence};
  const cmd=carrierDecisionCommand(report,form,'2026-11-21');assert.equal(cmd.approvedReason,null);assert.equal(cmd.deniedCents,'5001');
  assert.throws(()=>carrierDecisionCommand(report,{...form,approved:'600.00',approvedReason:'Full'},'2026-11-21'));
  assert.throws(()=>carrierDecisionCommand(report,{...form,deniedReason:''},'2026-11-21'));
  assert.throws(()=>carrierDecisionCommand(report,{...form,denied:'0.00',deniedReason:''},'2026-11-21'));
});
