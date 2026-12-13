import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import type {SectionEvent,Values} from '../src/roof-sections/forms.js';
import {projectWarranty} from '../src/roof-sections/warranty-work.js';

function model(){
  const events:SectionEvent[]=[],jobId=randomUUID(),sectionId=randomUUID(),actor=randomUUID();
  function add(kind:string,values:Values){
    const e={id:randomUUID(),jobId,sectionId,actor,kind,values,createdAt:'2025-06-01T00:00:00Z',revision:events.length+1,
      previousSha256:events.at(-1)?.sha256??null,sha256:events.length.toString(16).padStart(64,'0')};
    events.push(e);return e.id;
  }
  const project=()=>projectWarranty(events,'2025-06-01');
  return {add,project};
}

test('registration reports the live requirement, provider return and corrected filing under one stable work ID',()=>{
  const {add,project}=model(),coverage=add('coverage_record',{reference:'W-1'});
  assert.equal(project()[0]!.kind,'registration_review');
  const root=add('registration_requirement',{coverage,requirement:'Required',owner:'Sam',dueOn:'2025-05-10'});
  const current=add('registration_requirement',{coverage,previous:root,requirement:'Required',owner:'Jo',dueOn:'2025-05-30'});
  assert.deepEqual(project().map(w=>[w.id,w.source.id,w.kind,w.owner,w.dueOn]),[[root,current,'registration_due','Jo','2025-05-30']]);
  const filing=add('registration_application',{requirement:current,reference:'F-1'});
  assert.equal(project()[0]!.kind,'registration_response');
  const returned=add('registration_reply',{submission:filing,status:'Returned for correction',detail:'Missing signed page',owner:'Jo',dueOn:'2025-06-04'});
  assert.deepEqual(project().map(w=>[w.id,w.source.id,w.kind]),[[root,returned,'registration_correction']]);
  const corrected=add('registration_resubmission',{application:filing,reply:returned,reference:'F-2'});
  assert.equal(project()[0]!.source.id,corrected);
  add('registration_reply',{submission:corrected,status:'Confirmed registered'});
  assert.deepEqual(project(),[]);
});

test('claim queue follows incomplete evidence, current appeals, remedy verification, reopening and retirement',()=>{
  const {add,project}=model(),coverage=add('coverage_record',{reference:'W-2'});
  add('registration_requirement',{coverage,requirement:'Not required'});
  const claim=add('coverage_claim',{coverage,reference:'Claim C'}),decision=add('coverage_response',{claim,decision:'Partially accepted',source:'Provider letter'});
  const request=add('claim_evidence_request',{claim,description:'Photo',owner:'Jo',dueOn:'2025-06-03'});
  const partial=add('claim_evidence_delivery',{request,result:'Partial',remaining:'Wide photo',owner:'Sam',dueOn:'2025-06-07'});
  const appeal=add('claim_appeal',{decision,grounds:'Roof curb',owner:'Company',dueOn:'2025-06-11'});
  assert.equal(project().find(w=>w.id===request)!.source.id,partial);assert.ok(project().some(w=>w.kind==='appeal_follow_up'));
  add('claim_evidence_delivery',{request,result:'Complete'});add('appeal_update',{appeal,status:'Withdrawn'});
  assert.deepEqual(project().map(w=>w.kind),['remedy_due']);
  const remedy=add('warranty_remedy',{decision,detail:'Replacement roll'});
  assert.equal(project()[0]!.id,remedy);
  const disputed=add('remedy_verification',{remedy,result:'Disputed',detail:'Wrong color',owner:'Desk',dueOn:'2025-07-01'});
  assert.equal(project()[0]!.source.id,disputed);
  add('remedy_verification',{remedy,result:'Fulfilled'});assert.equal(project()[0]!.kind,'claim_closeout');
  const closed=add('claim_closeout',{claim,decision,state:'Close'});assert.deepEqual(project(),[]);
  const reopened=add('claim_closeout',{claim,previous:closed,state:'Reopen',owner:'Sue',dueOn:'2025-07-02'});
  assert.deepEqual(project().map(w=>[w.id,w.source.id,w.owner]),[[claim,reopened,'Sue']]);
  add('retire',{});assert.deepEqual(project(),[]);
});
