import test from 'node:test';
import assert from 'node:assert/strict';
import {instrumentCommand,validAuthority,validInstrumentEvent,validInstrumentReport} from '../src/lib/amendment-instruments.mjs';
const h='a'.repeat(64),b='b'.repeat(64),s='c'.repeat(64),now=Date.parse('2026-11-21T17:00:00Z'),a={amendmentId:'am'};
const evidence={kind:'external_reference',reference:'Original signed document',sha256:h},later={...evidence,reference:'Later signed agreement',sha256:b};
const original={id:'original',revision:2,sha256:h,kind:'original_signature',netChangeCents:'10000',signerName:'Owner',signedDate:'2026-11-03',
  effectiveDate:'2026-11-04',verifiedAt:'2026-11-05T13:00:00Z',timeZone:'America/Chicago',evidence,sourceAllocations:[]};
const report={revision:0,sha256:null,latestAuthority:original,originalAuthority:original,effectiveAuthority:original,pending:null,items:[],nextBeforeRevision:null,
  candidates:[{linkId:'link',code:'RF',sourceCents:'5000',availableCents:'3000'}]};
const draft={basis:null,priorSha256:h,changeType:'replacement',signerName:'Other authorized signer',signedDate:'2026-11-20',effectiveDate:'2026-11-18',
  reason:'Signed scope adjustment',net:'-12.30',evidence:later,allocations:{'link|RF':'25'}};
test('replacement supports deductions with explicit source holds and independently dated legal effect',()=>{
  const result=instrumentCommand(report,draft,now);
  assert.equal(result.netChangeCents,'-1230');assert.deepEqual(result.sourceAllocations,[{linkId:'link',code:'RF',amountCents:'2500'}]);
  for(const delta of [{signedDate:'2026-11-22'},{effectiveDate:'2026-11-01'},{evidence},{allocations:{'link|RF':'30.01'}}])
    assert.throws(()=>instrumentCommand(report,{...draft,...delta},now));
  const rescind=instrumentCommand(report,{...draft,changeType:'rescission'},now);
  assert.equal(rescind.netChangeCents,'0');assert.deepEqual(rescind.sourceAllocations,[]);
});
test('future-effective authority remains distinct from current authority and true delta is checked',()=>{
  const event={id:'later',amendmentId:'am',revision:2,sha256:s,status:'verified',priorAuthority:original,changeType:'replacement',
    netChangeCents:'-1230',deltaCents:'-11230',signedDate:'2026-11-20',effectiveDate:'2027-01-01',signerName:'Owner',reason:'Replaced',
    evidence:later,sourceAllocations:[],recordedBy:'admin',actor:'controller',reviewNote:'Signed copy checked.'};
  const future={...original,id:'future',sha256:s,evidence:later,kind:'replacement',effectiveDate:'2027-01-01',netChangeCents:'-1230'};
  assert.equal(validAuthority(future),true);
  assert.equal(validInstrumentEvent(event,a),true);
  assert.equal(validInstrumentEvent({...event,deltaCents:'-1230'},a),false);
  assert.equal(validInstrumentEvent({...event,actor:'admin'},a),false);
  assert.equal(validInstrumentReport({...report,revision:2,sha256:s,items:[event],latestAuthority:future,effectiveAuthority:original},a),true);
});
