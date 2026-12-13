import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {sectionCases,sectionPrerequisites,caseValues} from './helpers/roof-section-cases.js';
import {serviceTicketFixture} from './helpers/service-ticket-fixture.js';

for(const [phase,scenario] of Object.entries(sectionCases)){
  if(scenario.kind==='register')continue;
  test(phase+' validates, saves and replays '+scenario.kind+' on its selected roof section',async()=>{
    const f=await serviceTicketFixture();
    try{
      const before=await f.effects(),{section,api,values,refs}=await sectionPrerequisites(f,phase);
      const suffix='/'+section.id+'/observations/'+scenario.kind;
      const body={expectedSha256:section.latestSha256,expectedRevision:section.revision,values};
      const denied=await api.post(suffix,body,randomUUID(),'reader');
      assert.equal(denied.statusCode,403,denied.body);
      for(const actor of ['offsite','otherCompany']){
        const wrongScope=await api.post(suffix,body,randomUUID(),actor);
        assert.ok([403,404].includes(wrongScope.statusCode),wrongScope.body);
      }
      assert.ok(scenario.invalid,'Supply an invalid input that exercises '+scenario.kind);
      const invalid=await api.post(suffix,{...body,values:{...values,...caseValues(scenario.invalid,refs)}});
      assert.equal(invalid.statusCode,400,invalid.body);
      const referenced=Object.entries(scenario.values).find(([,v])=>typeof v==='object'&&v.$ref!=='ticket');
      if(referenced){
        const [field,value]=referenced;
        assert.ok(typeof value==='object');
        const other=await sectionPrerequisites(f,phase,'Other property section');
        const wrongRef=await api.post(suffix,{...body,values:{...values,[field]:other.refs.get(value.$ref)}});
        assert.equal(wrongRef.statusCode,400,wrongRef.body);
      }
      const stale=await api.post(suffix,{...body,expectedSha256:'0'.repeat(64)});
      assert.equal(stale.statusCode,409,stale.body);
      const key=randomUUID(),saved=await api.post(suffix,body,key);
      assert.equal(saved.statusCode,201,saved.body);
      const {event,section:updated}=saved.json();
      assert.deepEqual(event.values,values);assert.equal(event.kind,scenario.kind);
      assert.equal(event.sectionId,section.id);assert.equal(event.jobId,f.job.id);
      assert.equal(event.actor,f.writer.subject);assert.equal(event.revision,section.revision+1);
      assert.equal(event.previousSha256,section.latestSha256);assert.equal(updated.latestSha256,event.sha256);
      const replay=await api.post(suffix,body,key);
      assert.equal(replay.statusCode,200,replay.body);assert.deepEqual(replay.json().event,event);
      if(scenario.successThenInvalid){
        refs.set(phase,event.id);
        const duplicate=await api.post(suffix,{expectedRevision:updated.revision,expectedSha256:updated.latestSha256,
          values:{...values,...caseValues(scenario.successThenInvalid,refs)}});
        assert.ok([400,409].includes(duplicate.statusCode),duplicate.body);
      }
      const history=await api.get('/'+section.id+'/history','reader'),detail=await api.get('/'+section.id,'reader');
      assert.equal(history.statusCode,200,history.body);assert.equal(detail.statusCode,200,detail.body);
      assert.deepEqual(history.json().items[0],event);assert.deepEqual(detail.json().section,updated);
      assert.deepEqual(await f.effects(),before);
    }finally{await f.close();}
  });
}
