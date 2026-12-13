import {agreementTerm,entry,latest,openBooking,related,termCovers} from './agreement-scope.js';
import type {SectionEvent} from './forms.js';
import type {ProgramWork} from './program-work.js';

export const agreementWorkKinds={
  milestone_evidence_due:'Billing evidence due',milestone_waiting_visit:'Awaiting visit completion',milestone_visit_exception:'Replan milestone visit',
  milestone_receipt_due:'Awaiting controller response',milestone_returned:'Correct returned billing evidence',
  renewal_outreach:'Send renewal notice',renewal_reply:'Awaiting renewal response',renewal_changes:'Follow up requested changes',renewal_signature:'Obtain signed renewal',
  visit_access_plan_due:'Prepare visit access',visit_access_reply_due:'Awaiting access confirmation',visit_access_denied:'Resolve denied access',
  visit_exception:'Resolve visit exception',visit_readiness_review:'Review crew readiness',visit_ready:'Ready for visit'
};
type Kind=keyof typeof agreementWorkKinds;
function work(root:SectionEvent,source:SectionEvent,kind:Kind,dueOn:unknown,owner:unknown,summary:unknown):ProgramWork{
  return {id:root.id,source,kind,dueOn:typeof dueOn==='string'?dueOn:null,owner:typeof owner==='string'?owner:null,summary:String(summary)};
}

export function projectAgreement(history:SectionEvent[],_asOf:string):ProgramWork[]{
  if(history.some(e=>e.kind==='retire'))return [];
  const rows:ProgramWork[]=[];
  for(const milestone of history.filter(e=>e.kind==='billing_milestone')){
    if(latest(history,'billing_milestone','previous',milestone.id))continue;
    let root=milestone;while(root.values.previous)root=entry(history,root.values.previous);
    const delivery=latest(history,'milestone_evidence','milestone',milestone.id),label=milestone.values.code;
    if(delivery){
      const receipt=latest(history,'milestone_receipt','delivery',delivery.id);
      if(!receipt)rows.push(work(root,delivery,'milestone_receipt_due',delivery.values.replyOn,delivery.values.recipient,label));
      else if(receipt.values.outcome==='Returned')rows.push(work(root,receipt,'milestone_returned',receipt.values.followUpOn,receipt.values.owner,label));
      continue;
    }
    const version=entry(history,milestone.values.version);
    if(agreementTerm(history,version).end||!termCovers(history,version,milestone.values.dueOn))continue;
    let kind:Kind='milestone_evidence_due',evidence=milestone;
    if(milestone.values.trigger==='Completed visit'){
      const completion=latest(history,'visit_done','visit',milestone.values.visit),missed=latest(history,'visit_missed','visit',milestone.values.visit);
      if(!completion&&!missed)kind='milestone_waiting_visit';
      else {evidence=completion??missed!;if(completion?.values.result!=='Completed as scoped')kind='milestone_visit_exception';}
    }
    rows.push(work(root,evidence,kind,milestone.values.dueOn,milestone.values.owner,label));
  }
  for(const notice of history.filter(e=>e.kind==='renewal_notice')){
    const version=entry(history,notice.values.version),term=agreementTerm(history,version);
    if(term.end||term.versions.at(-1)?.id!==version.id)continue;
    const contact=latest(history,'renewal_contact','notice',notice.id),label=entry(history,version.values.agreement).values.reference;
    if(!contact){rows.push(work(notice,notice,'renewal_outreach',notice.values.noticeOn,notice.values.owner,label));continue;}
    const intent=latest(history,'renewal_intent','contact',contact.id);
    if(!intent)rows.push(work(notice,contact,'renewal_reply',contact.values.replyOn,contact.values.owner,label));
    else if(intent.values.outcome!=='Declines renewal')rows.push(work(notice,intent,
      intent.values.outcome==='Requests changes'?'renewal_changes':'renewal_signature',intent.values.followUpOn,intent.values.owner,label));
  }
  // Assigned site issues and delivered financial evidence still require their recorded resolution after an agreement ends.
  for(const issue of history.filter(e=>e.kind==='visit_exception'))if(!latest(history,'visit_exception_resolution','exception',issue.id)){
    rows.push(work(issue,issue,'visit_exception',issue.values.dueOn,issue.values.owner,issue.values.problem));
  }
  for(const visit of history.filter(e=>e.kind==='visit_due')){
    const booking=openBooking(history,visit);if(!booking)continue;
    const due=booking.values.dueOn,label=visit.values.scope,plan=latest(history,'visit_access_plan','booking',booking.id);
    if(!plan){rows.push(work(visit,booking,'visit_access_plan_due',due,visit.values.owner,label));continue;}
    const reply=latest(history,'visit_access_reply','plan',plan.id);
    if(!reply){rows.push(work(visit,plan,'visit_access_reply_due',due,plan.values.owner,label));continue;}
    if(reply.values.outcome==='Denied'){rows.push(work(visit,reply,'visit_access_denied',reply.values.followUpOn,plan.values.owner,label));continue;}
    const resolved=related(history,'visit_exception','visit',visit.id).map(e=>latest(history,'visit_exception_resolution','exception',e.id));
    if(resolved.some(e=>!e))continue;
    const reviewed=latest(history,'visit_readiness','confirmation',reply.id);
    if(reviewed&&resolved.every(e=>e!.revision<reviewed.revision))rows.push(work(visit,reviewed,'visit_ready',due,reviewed.values.crew,label));
    else rows.push(work(visit,resolved.reduce<SectionEvent>((last,e)=>e!.revision>last.revision?e!:last,reply),'visit_readiness_review',due,plan.values.owner,label));
  }
  return rows;
}
