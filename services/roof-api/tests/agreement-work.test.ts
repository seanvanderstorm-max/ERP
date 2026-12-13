import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import type {SectionEvent,Values} from '../src/roof-sections/forms.js';
import {agreementWorkKinds,projectAgreement} from '../src/roof-sections/agreement-work.js';

test('agreement work reconciles each pending stage to the current exact source and retains only actionable obligations',()=>{
  const history:SectionEvent[]=[],seen=new Set<string>();
  const add=(kind:string,values:Values)=>{
    const event:SectionEvent={id:randomUUID(),sectionId:'test-section',jobId:'test-job',kind,revision:history.length+1,
      previousSha256:history.at(-1)?.sha256??null,values,actor:'fixture',createdAt:'2025-06-01',sha256:String(history.length+1).padStart(64,'0')};
    history.push(event);return event;
  };
  const rows=()=>projectAgreement(history,'2025-08-01');
  const expect=(kind:keyof typeof agreementWorkKinds,root:SectionEvent,source:SectionEvent)=>{
    const matching=rows().filter(r=>r.id===root.id&&r.kind===kind);assert.equal(matching.length,1,kind);
    assert.equal(matching[0]!.source.sha256,source.sha256);seen.add(kind);return matching[0]!;
  };
  const draft=add('agreement_draft',{startsOn:'2025-05-01',endsOn:'2025-12-31',reference:'AC-14'});
  const ver=add('agreement_start',{agreement:draft.id,authorizedOn:'2025-05-01'});
  const calendar=add('billing_milestone',{version:ver.id,code:'Installment A',dueOn:'2025-08-01',owner:'Service desk',trigger:'Calendar date'});
  assert.equal(expect('milestone_evidence_due',calendar,calendar).owner,'Service desk');
  const replacement=add('billing_milestone',{...calendar.values,previous:calendar.id,dueOn:'2025-08-05'});
  assert.equal(expect('milestone_evidence_due',calendar,replacement).dueOn,'2025-08-05');
  const delivery=add('milestone_evidence',{milestone:replacement.id,replyOn:'2025-08-09',recipient:'Controller desk'});
  expect('milestone_receipt_due',calendar,delivery);
  const returned=add('milestone_receipt',{delivery:delivery.id,outcome:'Returned',followUpOn:'2025-08-12',owner:'Service lead'});
  expect('milestone_returned',calendar,returned);
  const notice=add('renewal_notice',{version:ver.id,noticeOn:'2025-10-01',owner:'Office'});
  expect('renewal_outreach',notice,notice);
  const contact=add('renewal_contact',{notice:notice.id,replyOn:'2025-10-07',owner:'Office'});expect('renewal_reply',notice,contact);
  const change=add('renewal_intent',{contact:contact.id,outcome:'Requests changes',owner:'Office',followUpOn:'2025-10-10'});expect('renewal_changes',notice,change);
  const contact2=add('renewal_contact',{...contact.values});expect('renewal_reply',notice,contact2);
  const intent=add('renewal_intent',{contact:contact2.id,outcome:'Wants renewal',owner:'Manager',followUpOn:'2025-10-11'});expect('renewal_signature',notice,intent);
  const visit=add('visit_due',{version:ver.id,dueOn:'2025-07-15',scope:'Drain inspection',owner:'Office'});
  expect('visit_access_plan_due',visit,visit);
  const planned=add('billing_milestone',{version:ver.id,visit:visit.id,trigger:'Completed visit',dueOn:'2025-07-20',owner:'Service desk',code:'Work-based'});
  expect('milestone_waiting_visit',planned,planned);
  const plan=add('visit_access_plan',{booking:visit.id,owner:'Dispatcher'});expect('visit_access_reply_due',visit,plan);
  const denied=add('visit_access_reply',{plan:plan.id,outcome:'Denied',followUpOn:'2025-07-10'});expect('visit_access_denied',visit,denied);
  const yes=add('visit_access_reply',{plan:plan.id,outcome:'Confirmed'});expect('visit_readiness_review',visit,yes);
  const ready=add('visit_readiness',{confirmation:yes.id,crew:'Maintenance crew'});expect('visit_ready',visit,ready);
  const issue=add('visit_exception',{visit:visit.id,problem:'Escort unavailable',dueOn:'2025-07-14',owner:'Lead'});expect('visit_exception',issue,issue);
  assert.ok(!rows().some(r=>r.id===visit.id));
  const resolved=add('visit_exception_resolution',{exception:issue.id});expect('visit_readiness_review',visit,resolved);
  const booked=add('visit_rebook',{visit:visit.id,dueOn:'2025-07-16'});expect('visit_access_plan_due',visit,booked);
  const lastIssue=add('visit_exception',{visit:visit.id,owner:'Service lead',problem:'Access certificate',dueOn:'2025-07-16'});
  const missed=add('visit_missed',{visit:visit.id});expect('milestone_visit_exception',planned,missed);
  assert.ok(!rows().some(r=>r.id===visit.id));
  add('agreement_end',{agreement:draft.id,endedOn:'2025-11-01'});
  assert.deepEqual(new Set(rows().map(r=>r.id)),new Set([calendar.id,lastIssue.id]));
  const corrected=add('milestone_evidence',{...delivery.values});expect('milestone_receipt_due',calendar,corrected);
  add('milestone_receipt',{delivery:corrected.id,outcome:'Accepted'});add('visit_exception_resolution',{exception:lastIssue.id});assert.deepEqual(rows(),[]);
  assert.deepEqual([...seen].sort(),Object.keys(agreementWorkKinds).sort());
  add('visit_exception',{visit:visit.id,owner:'Lead',problem:'Pending issue',dueOn:'2025-08-02'});
  add('retire',{});assert.deepEqual(rows(),[]);
});
