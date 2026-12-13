import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {createRecord} from '../src/commands/receipt.js';
import {uploadDocument} from '../src/documents/service.js';
import {createApp} from '../src/http/app.js';
import {caseHead,mortgageDrawFixture} from './helpers/mortgage-draw.js';

async function inspectionFixture(){
  const f=await mortgageDrawFixture();
  try{
    const saved=await f.post(f.C,f.schedule);assert.equal(saved.statusCode,201,saved.body);const first=saved.json().event;
    const today=(await f.get(f.C)).json().documentChecklist.asOfDate;
    const result={action:'record_inspection_outcome',...caseHead(first),inspectionId:first.id,appointmentSha256:first.sha256,outcomeDate:today,
      outcome:'conditional',reportedBy:'Lender inspector Ortiz',findings:'Dry-in complete.\nRidge photograph still required.',
      evidence:{kind:'external_reference',reference:'Inspection findings 14',sha256:null}};
    const move={action:'reschedule_inspection',...caseHead(first),inspectionId:first.id,appointmentSha256:first.sha256,termsSha256:f.draw.sha256,
      scheduledDate:'2026-12-02',scheduledAt:null,inspectorName:'Lender desk',location:null,sourceReference:'Appointment notice 25',reason:'Access changed'};
    return {...f,first,result,move};
  }catch(e){await f.close();throw e;}
}
test('dated draw inspection results attach only to their exact appointment even after it is replaced, with separate missed, completed and awaiting states',async()=>{
  const f=await inspectionFixture();
  try{
    const moved=await f.post(f.C,f.move);assert.equal(moved.statusCode,201,moved.body);const b=moved.json().event;
    const key=randomUUID(),old={...f.result,...caseHead(b)},observed=await f.post(f.C,old,key);assert.equal(observed.statusCode,201,observed.body);
    const c=observed.json().event;let dto=(await f.get(f.C)).json(),item=dto.inspections.items[0];
    assert.equal(c.data.appointment.sha256,f.first.sha256);assert.equal(item.status,'scheduled');
    assert.equal(item.appointments[0].activeOutcome.findings,f.result.findings);assert.equal(item.appointments[1].activeOutcome,undefined);
    const current={...f.result,...caseHead(c),appointmentSha256:b.sha256,outcome:'not_performed',findings:'Visit recorded as missed, no roof inspection'};
    const runs=await Promise.all([f.post(f.C,current),f.post(f.C,{...current,outcome:'passed'})]);assert.deepEqual(runs.map(v=>v.statusCode).sort(),[201,409]);
    const d=runs.find(r=>r.statusCode===201)!.json().event;dto=(await f.get(f.C)).json();item=dto.inspections.items[0];
    assert.equal(item.status,d.data.outcome==='not_performed'?'not_performed':'completed');
    const retract={action:'retract_inspection_outcome',...caseHead(d),inspectionId:f.first.id,appointmentSha256:b.sha256,outcomeSha256:d.sha256,
      reason:'Lender corrected its first message',sourceReference:'Supervisor clarification 15'};
    assert.equal((await f.post(f.C,{...retract,outcomeSha256:c.sha256})).statusCode,409);
    const fixed=await f.post(f.C,retract);assert.equal(fixed.statusCode,201,fixed.body);const e=fixed.json().event;
    item=(await f.get(f.C)).json().inspections.items[0];assert.equal(item.status,'scheduled');assert.equal(item.appointments[1].activeOutcome,null);
    assert.equal(item.appointments[1].outcomeHistory[0].retraction.event.sha256,e.sha256);assert.equal(item.appointments[0].activeOutcome.event.sha256,c.sha256);
    const missed=(await f.post(f.C,{...current,...caseHead(e)})).json().event;
    const booked=await f.post(f.C,{...f.move,...caseHead(missed),appointmentSha256:b.sha256,scheduledDate:'2026-12-15'});assert.equal(booked.statusCode,201,booked.body);
    const latest=booked.json().event,complete=await f.post(f.C,{...old,...caseHead(latest),appointmentSha256:latest.sha256,outcome:'completed_without_determination'});
    assert.equal(complete.statusCode,201,complete.body);dto=(await f.get(f.C)).json();item=dto.inspections.items[0];
    assert.equal(item.status,'completed');assert.deepEqual(item.appointments.map((a:Record<string,any>)=>a.activeOutcome.outcome),['conditional','not_performed','completed_without_determination']);
    assert.equal((await f.post(f.C,{...f.move,...caseHead(complete.json().event),appointmentSha256:latest.sha256,scheduledDate:'2030-01-01'})).statusCode,409);
    assert.equal(dto.currentCheck.releasedCents,'0');assert.equal(dto.draws.items[0].remainingCents,f.drawTerms.maximumCents);
    assert.deepEqual((await f.post(f.C,old,key)).json().event,c);assert.deepEqual((await f.get('/handoff')).json().report.mortgageCases[0].case.inspections,dto.inspections);
    const manifest=await collectionObservationsManifest(f.db.pool,f.writer);assert.deepEqual(manifest.mortgageCaseEvents?.slice(-4).map(r=>r.event.id),[e.id,missed.id,latest.id,complete.json().event.id]);
  }finally{await f.close();}
});
test('inspection proof requires an existing appointment, a verified private version from the exact job and permission to use it',async()=>{
  const f=await inspectionFixture(),limited=createApp({pool:f.db.pool,authenticate:async()=>({...f.writer,grants:f.writer.grants.filter(g=>g!=='documents:read')})});
  try{
    for(const invalid of [{outcome:'unknown_checkbox'},{outcomeDate:'9999-01-01'},{findings:''},{reportedBy:''},{evidence:{kind:'external_reference',reference:''}}])
      assert.equal((await f.post(f.C,{...f.result,...invalid})).statusCode,400);
    assert.equal((await f.post(f.C,{...f.result,appointmentSha256:f.draw.sha256})).statusCode,409);
    assert.equal((await f.post(f.C,f.result,randomUUID(),'reader')).statusCode,403);
    const other=(await createRecord(f.db.pool,f.writer,{kind:'jobs',key:randomUUID(),payload:{customerId:f.job.customerId,propertyId:f.job.propertyId,branchId:f.job.branchId,
      number:'OTHER-INSPECTION',name:'Other roof using same owner'}})).result.record;
    const upload=async(jobId:string)=>{
      const up=(await uploadDocument(f.db.pool,f.writer,{jobId,key:randomUUID(),filename:'inspection.pdf',mediaType:'application/pdf',
        bytes:Buffer.from('%PDF-1.4\nSynthetic inspection report\n%%EOF\n')},{scanner:{name:'clean-fixture',scan:async()=>'clean' as const}})).result;
      return {kind:'job_document',documentId:up.document.id,versionId:up.version.id,sha256:up.version.sha256};
    };
    const wrong=await upload(String(other.id)),proof=await upload(f.job.id);
    assert.equal((await f.post(f.C,{...f.result,evidence:wrong})).statusCode,409);
    assert.equal((await f.post(f.C,{...f.result,evidence:{...proof,sha256:'a'.repeat(64)}})).statusCode,409);
    const payload={...f.result,evidence:proof};assert.equal((await limited.inject({url:f.url+f.C,method:'POST',headers:{authorization:'user','idempotency-key':randomUUID()},payload})).statusCode,403);
    const r=await f.post(f.C,payload);assert.equal(r.statusCode,201,r.body);
    assert.deepEqual((await f.get(f.C)).json().inspections.items[0].appointments[0].activeOutcome.evidence,proof);
    assert.deepEqual((await f.get(f.C+'/history')).json().items[0].data.evidence,proof);
  }finally{await limited.close();await f.close();}
});
