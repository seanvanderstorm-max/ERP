import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sectionPrerequisites} from './helpers/roof-section-cases.js';
import {serviceTicketFixture} from './helpers/service-ticket-fixture.js';

test('open evidence and appeals block closeout, closing requires an actual remedy on an accepted claim, reopening preserves its earlier closure',async()=>{
  const f=await serviceTicketFixture();
  try{
    const before=await f.effects(),s=await sectionPrerequisites(f,'P7GH');let head=s.section;
    async function save(kind:string,values:object,status=201){
      const r=await s.api.post('/'+head.id+'/observations/'+kind,{expectedRevision:head.revision,expectedSha256:head.latestSha256,values});
      assert.equal(r.statusCode,status,r.body);if(status===201)head=r.json().section;return r.json().event;
    }
    const close={...s.values,recordedOn:'2025-06-02'};
    const request=await save('claim_evidence_request',{claim:s.refs.get('P7DS'),requestedOn:'2025-05-09',dueOn:'2025-05-17',
      item:'Photo 7',owner:'Field supervisor',description:'Receipt photo',source:'Provider correspondence 51'});
    await save('claim_closeout',close,400);
    await save('claim_evidence_delivery',{request:request.id,deliveredOn:'2025-05-10',result:'Complete',deliveredBy:'Office',
      source:'Portal receipt 7',contents:'Receipt photo set'});
    const appeal=await save('claim_appeal',{decision:s.refs.get('P7DT'),submittedOn:'2025-05-09',reference:'Appeal 1',grounds:'Scope limitation',
      owner:'Office',dueOn:'2025-05-20',source:'Filing receipt A1'});
    await save('claim_closeout',close,400);
    await save('appeal_update',{appeal:appeal.id,receivedOn:'2025-05-15',status:'Decision issued',
      decision:s.refs.get('P7DT'),source:'Reused decision',detail:'Earlier letter'},400);
    await save('appeal_update',{appeal:appeal.id,receivedOn:'2025-05-15',status:'Withdrawn',source:'Withdrawal receipt',detail:'Owner withdrew remaining challenge'});
    const closed=await save('claim_closeout',close);
    const outreach={claim:s.refs.get('P7DS'),contactedOn:'2025-06-04',contact:'Provider desk',status:'Awaiting provider',source:'New provider letter',
      detail:'Provider requests clarification',owner:'Lead',dueOn:'2025-06-10'};
    await save('claim_follow_up',outreach,400);
    const reopened=await save('claim_closeout',{claim:s.refs.get('P7DS'),previous:closed.id,recordedOn:'2025-06-03',state:'Reopen',reviewer:'Controller',
      reason:'Provider reopened its inquiry',source:'Reopening letter',owner:'Lead',dueOn:'2025-06-10'});
    await save('claim_follow_up',outreach);
    await save('claim_closeout',{...close,previous:reopened.id,recordedOn:'2025-06-05'},400);
    assert.deepEqual(await f.effects(),before);
  }finally{await f.close();}
});

test('section retirement preserves the accepted transfer or withdrawal of open warranty work and allows ordinary retirement after confirmation',async()=>{
  const f=await serviceTicketFixture();
  try{
    const before=await f.effects();
    const retirement={retiredOn:'2025-06-01',reason:'Roof system replaced',source:'Replacement certificate',
      detail:'Original section retired after replacement'};
    const handoff={warrantyDisposition:'Accepted transfer',warrantyEffectiveOn:'2025-05-30',warrantyAuthority:'Receiving service manager',
      warrantyDestination:'Successor roof service desk, case WR-51',warrantyEvidence:'Signed handoff receipt 51',warrantyReason:'Complete the outstanding registration on the successor case'};
    async function model(phase:string,name:string){
      const s=await sectionPrerequisites(f,phase,name);let h=s.section;
      return {s,add:async(kind:string,values:object,status=201)=>{
        const r=await s.api.post('/'+h.id+'/observations/'+kind,{expectedRevision:h.revision,expectedSha256:h.latestSha256,values});
        assert.equal(r.statusCode,status,r.body);if(status===201)h=r.json().section;return r.json().event;
      }};
    }
    const a=await model('P7FV','Transfer original roof file');
    await a.add('retire',retirement,400);
    await a.add('retire',{...retirement,...handoff,warrantyDestination:''},400);
    await a.add('retire',{...retirement,...handoff,warrantyEffectiveOn:'2025-05-01'},400);
    const retired=await a.add('retire',{...retirement,...handoff});assert.equal(retired.values.warrantyDestination,handoff.warrantyDestination);
    const b=await model('P7GC','Withdraw unanswered provider claim');
    await b.add('retire',retirement,400);
    const retired2=await b.add('retire',{...retirement,warrantyDisposition:'Authorized withdrawal',warrantyEffectiveOn:'2025-05-30',
      warrantyAuthority:'Owner representative',warrantyEvidence:'Signed owner direction dated May 30',warrantyReason:'Owner closed the unadjudicated request after roof replacement'});
    assert.equal(retired2.values.warrantyDisposition,'Authorized withdrawal');
    const c=await model('P7FV','Completed section registration');
    const filing=await c.add('registration_resubmission',c.s.values);
    await c.add('registration_reply',{submission:filing.id,receivedOn:'2025-05-12',status:'Confirmed registered',
      providerRef:'Certificate 52',source:'Provider confirmation',detail:'Final confirmation on file'});
    const retired3=await c.add('retire',retirement);assert.equal(retired3.values.warrantyDisposition,undefined);
    assert.deepEqual(await f.effects(),before);
  }finally{await f.close();}
});
