import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sectionCases,sectionPrerequisites,caseValues} from './helpers/roof-section-cases.js';
import {serviceTicketFixture} from './helpers/service-ticket-fixture.js';

test('agreement queue follows delivery, return, corrected delivery and controller receipt without changes to accounting',async()=>{
  const f=await serviceTicketFixture();
  try{
    const before=await f.effects(),seed=await sectionPrerequisites(f,'P7GM');
    let section=seed.section;
    async function record(phase:string,overrides:Record<string,string>={}){
      const spec=sectionCases[phase]!,res=await seed.api.post('/'+section.id+'/observations/'+spec.kind,{
        expectedRevision:section.revision,expectedSha256:section.latestSha256,values:{...caseValues(spec.values,seed.refs),...overrides}});
      assert.equal(res.statusCode,201,res.body);section=res.json().section;
      const event=res.json().event;seed.refs.set(phase,event.id);return event;
    }
    async function queue(kind:string,actor='reader'){
      const p=await f.app.inject({url:'/v1/roof-programs/agreements/work?asOf=2025-08-08&kind='+kind,headers:{authorization:actor}});
      assert.equal(p.statusCode,200,p.body);return p.json().items;
    }
    const milestone=await record('P7GM');assert.equal((await queue('milestone_evidence_due'))[0].sourceEventId,milestone.id);
    const evidence=await record('P7GN');
    assert.deepEqual(await queue('milestone_evidence_due'),[]);
    assert.equal((await queue('milestone_receipt_due'))[0].sourceSha256,evidence.sha256);
    assert.deepEqual(await queue('milestone_receipt_due','offsite'),[]);
    assert.deepEqual(await queue('milestone_receipt_due','otherCompany'),[]);
    const returned=await record('P7GO',{outcome:'Returned',owner:'Agreement desk',followUpOn:'2025-08-08',findings:'Attach the visit signoff'});
    assert.equal((await queue('milestone_returned'))[0].sourceSha256,returned.sha256);
    assert.deepEqual(await queue('milestone_receipt_due'),[]);
    const corrected=await record('P7GN',{deliveredOn:'2025-08-06',replyOn:'2025-08-09',source:'Revised packet with signoff'});
    assert.equal((await queue('milestone_receipt_due'))[0].sourceEventId,corrected.id);
    assert.deepEqual(await queue('milestone_returned'),[]);
    const receipt=await record('P7GO',{receivedOn:'2025-08-07',source:'Receipt of corrected packet'});
    assert.deepEqual(await queue('milestone_receipt_due'),[]);
    assert.deepEqual(await queue('milestone_returned'),[]);
    const source=await seed.api.get('/'+section.id+'/events/'+receipt.id+'?expectedSha256='+receipt.sha256,'reader');
    assert.equal(source.statusCode,200,source.body);
    assert.deepEqual(source.json().event,receipt);
    assert.deepEqual(await f.effects(),before);
  }finally{await f.close();}
});
