import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sectionPrerequisites} from './helpers/roof-section-cases.js';
import {serviceTicketFixture} from './helpers/service-ticket-fixture.js';

test('partial evidence is traced to one requested item and completion on one item leaves its sibling open',async()=>{
  const f=await serviceTicketFixture();
  try{
    const s=await sectionPrerequisites(f,'P7FZ'),before=await f.effects();let head=s.section;
    async function save(kind:string,values:object,status=201){
      const r=await s.api.post('/'+head.id+'/observations/'+kind,{expectedRevision:head.revision,expectedSha256:head.latestSha256,values});
      assert.equal(r.statusCode,status,r.body);if(status===201)head=r.json().section;return r.json().event;
    }
    const item=await save('claim_evidence_request',{claim:s.refs.get('P7DS'),requestedOn:'2025-05-07',item:'WR91 item 2',
      description:'Takeoff notes',owner:'Service desk',dueOn:'2025-05-14',source:'Provider request WR-91'});
    const partial={...s.values,result:'Partial',source:'Partial upload 1',remaining:'Detail photo',owner:'Site lead',dueOn:'2025-05-13'};
    await save('claim_evidence_delivery',{...partial,dueOn:'2025-05-01'},400);
    await save('claim_evidence_delivery',partial);
    await save('claim_evidence_delivery',{...s.values,deliveredOn:'2025-05-09'});
    await save('claim_evidence_delivery',{...partial,source:'Late partial',deliveredOn:'2025-05-10'},400);
    const second=await save('claim_evidence_delivery',{...s.values,request:item.id,source:'Provider receipt 2'});
    assert.equal(second.values.request,item.id);
    assert.deepEqual(await f.effects(),before);
  }finally{await f.close();}
});
