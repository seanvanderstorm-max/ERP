import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sectionPrerequisites} from './helpers/roof-section-cases.js';
import {serviceTicketFixture} from './helpers/service-ticket-fixture.js';

test('corrective plans use the current field verification for the exact finding and preserve unsuccessful checks',async()=>{
  const f=await serviceTicketFixture();
  try{
    const before=await f.effects(),s=await sectionPrerequisites(f,'P7GC');let section=s.section;
    async function add(kind:string,values:object,status=201){
      const r=await s.api.post('/'+section.id+'/observations/'+kind,{expectedRevision:section.revision,expectedSha256:section.latestSha256,values});
      assert.equal(r.statusCode,status,r.body);if(status===201)section=r.json().section;return r.json().event;
    }
    const other=await add('section_finding',{inspection:s.refs.get('P7DN'),category:'Membrane',location:'South edge',
      finding:'Second unrelated split',action:'Corrective work',followUpOn:'2025-05-10'});
    const repair=await add('section_repair',{finding:other.id,service:s.refs.get('P7DM'),completedOn:'2025-05-07',technician:'Service lead',work:'Patched seam'});
    const checks={checkedOn:'2025-05-07',reviewer:'Field supervisor',method:'Seam check',outcome:'Verified'};
    const wrong=await add('repair_verification',{...checks,repair:repair.id});
    await add('claim_work_verification',{...s.values,verification:wrong.id},400);
    const open=await add('repair_verification',{...checks,repair:s.refs.get('P7DP'),outcome:'Further repair needed',nextAction:'Seal corner',followUpOn:'2025-05-12'});
    await add('claim_work_verification',s.values,400);
    await add('claim_work_verification',{...s.values,verification:open.id},400);
    await add('claim_work_verification',{...s.values,verification:open.id,result:'Further work needed',owner:'Crew lead',dueOn:'2025-05-12'});
    const verified=await add('repair_verification',{...checks,checkedOn:'2025-05-12',repair:s.refs.get('P7DP')});
    const complete=await add('claim_work_verification',{...s.values,reviewedOn:'2025-05-13',verification:verified.id,source:'Final review 22'});
    assert.equal(complete.values.result,'Met');assert.deepEqual(await f.effects(),before);
  }finally{await f.close();}
});
