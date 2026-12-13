import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sectionPrerequisites} from './helpers/roof-section-cases.js';
import {serviceTicketFixture} from './helpers/service-ticket-fixture.js';

test('provider returns require the latest actual filing before confirmation and preserve all prior attempts',async()=>{
  const f=await serviceTicketFixture();
  try{
    const before=await f.effects(),s=await sectionPrerequisites(f,'P7FV');let head=s.section;
    async function record(kind:string,values:object,status=201){
      const saved=await s.api.post('/'+head.id+'/observations/'+kind,{expectedRevision:head.revision,expectedSha256:head.latestSha256,values});
      assert.equal(saved.statusCode,status,saved.body);
      if(status===201)head=saved.json().section;
      return saved.json().event;
    }
    const attempt=await record('registration_resubmission',s.values);
    const reply={submission:s.refs.get('P7FT'),receivedOn:'2025-05-08',status:'Confirmed registered',providerRef:'Registration 91',
      source:'Provider registration email',detail:'Provider confirmed processing of the corrected filing'};
    await record('registration_reply',reply,400);
    await record('registration_resubmission',{...s.values,reference:'Duplicate attempt'},400);
    const reviewed=await record('registration_reply',{...reply,submission:attempt.id});
    await record('registration_reply',{...reply,submission:attempt.id,source:'Repeated reply'},400);
    const events=(await s.api.get('/'+head.id+'/history')).json().items;
    assert.equal(events.filter((e:{kind:string})=>e.kind==='registration_reply').length,2);
    assert.equal(events[0].id,reviewed.id);assert.deepEqual(await f.effects(),before);
  }finally{await f.close();}
});
