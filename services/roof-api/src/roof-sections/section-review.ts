import {agreementTerm,termCovers,sameText} from './agreement-scope.js';
import type {SectionEvent} from './forms.js';
import type {Row} from './register.js';
import {ApiError} from '../domain/errors.js';
import {isoDate} from '../supplements/package-submissions.js';
export type ReviewRow={id:string;label:string;date:string;source:string};
export function inspectionDue(e:SectionEvent,cycle=1){return new Date(Date.parse(String(e.values.anchor)+'T12:00:00Z')+cycle*Number(e.values.days)*86400000).toISOString().slice(0,10);}
type Project=(events:SectionEvent[],day:string)=>ReviewRow[];
const reviews:Record<string,Project>={
 recurring:(events,day)=>events.filter(e=>e.kind==='visit_cadence').flatMap(rule=>{
 const version=events.find(e=>e.id===rule.values.version)!,t=agreementTerm(events,version),until=String(t.terms.values.endsOn)<day?String(t.terms.values.endsOn):day,
   dates:ReviewRow[]=[],interval=Number(t.terms.values.frequencyDays)*86400000,scheduled=events.filter(e=>e.kind==='visit_due'&&e.values.version===version.id&&sameText(e.values.scope,rule.values.scope));
 for(let ms=Date.parse(rule.values.firstDue+'T12:00:00Z');ms<=Date.parse(until+'T12:00:00Z');ms+=interval){
  const date=new Date(ms).toISOString().slice(0,10);if(!termCovers(events,version,date))continue;
  const matches=scheduled.filter(v=>v.values.dueOn===date),match=matches[0],outcome=match&&events.find(e=>e.values.visit===match.id&&['visit_missed','visit_done'].includes(e.kind)&&String(e.values.completedOn??e.values.decidedOn)<=day);
  const status=matches.length>1?'Duplicate bookings':!match?'Missing booking':outcome?.kind==='visit_missed'?'Missed visit':outcome?.kind==='visit_done'?'Completed visit':'Booked visit';
  dates.push({id:rule.id+'-'+date,date,label:status+' · '+rule.values.scope,source:rule.values.source+' · '+matches.length+' matching calendar entries'});
 }
 return dates;
 }),
 firstvisit:(events,day)=>{
 const window=30,latest=new Map<string,SectionEvent>(),returns=events.filter(e=>e.kind==='repeat_service'&&String(e.values.returnedOn)<=day),returnIds=new Set(returns.map(e=>e.values.returned));
 for(const e of events.filter(e=>e.kind==='visit_repair_outcome'&&String(e.values.completedOn)<=day))latest.set(String(e.values.visit),e);
 let eligible=0,resolved=0,immature=0,unclassified=0,unfinished=0;
 for(const [id,e] of latest){
  if(returnIds.has(id))continue;if(e.values.outcome!=='Completed'){unfinished++;continue;}
  const cutoff=new Date(Date.parse(String(e.values.completedOn)+'T12:00:00Z')+window*86400000).toISOString().slice(0,10);
  if(day<cutoff){immature++;continue;}
  const children=returns.filter(r=>r.values.earlier===id&&String(r.values.returnedOn)>=String(e.values.completedOn)&&String(r.values.returnedOn)<=cutoff);
  const decisions=children.map(r=>events.find(c=>c.kind==='service_classification'&&c.values.visit===r.values.returned&&String(c.values.decidedOn)<=day));
  const callback=decisions.some(d=>d?.values.disposition==='Callback');if(!callback&&decisions.some(d=>!d)){unclassified++;continue;}
  eligible++;if(!callback)resolved++;
 }
 return [{id:'first-visit',date:day,label:resolved+' of '+eligible+' first visits resolved',source:'30-day callback window · '+immature+' still in window · '+unclassified+' awaiting classification · '+unfinished+' unfinished visits'}];
 },
 uncoveredquotes:(events,day)=>events.filter(e=>e.kind==='uncovered_service_quote'&&String(e.values.issuedOn)<=day).map(q=>{
 const d=events.find(e=>e.id===q.values.response)!,a=events.find(e=>e.kind==='uncovered_quote_acceptance'&&e.values.quote===q.id&&String(e.values.acceptedOn)<=day);
 return {id:q.id,date:String(q.values.issuedOn),label:q.values.number+' · '+(a?'Accepted':'Issued')+' · Coverage '+d.values.decision,source:d.values.source+' · '+q.values.source+(a?' · '+a.values.source:'')};
 }),
 renewalcalls:(events,day)=>events.filter(e=>e.kind==='undecided_followup'&&String(e.values.scheduledOn)<=day).flatMap(e=>{
 const note=events.find(v=>v.id===e.values.conversation)!,c=events.find(v=>v.id===note.values.contact)!,n=events.find(v=>v.id===c.values.notice)!,v=events.find(a=>a.id===n.values.version)!,term=agreementTerm(events,v);
 if(events.some(a=>a.kind==='undecided_followup'&&a.values.conversation===note.id&&a.revision>e.revision&&String(a.values.scheduledOn)<=day||
    a.kind==='renewal_intent'&&a.values.contact===c.id&&String(a.values.decidedOn)<=day||
    a.kind==='renewal_contact'&&a.values.notice===n.id&&a.revision>c.revision&&String(a.values.contactedOn)<=day)||
    term.end&&String(term.end.values.endedOn)<=day||term.versions.some(a=>a.revision>v.revision&&String(a.values.authorizedOn)<=day))return [];
 return [{id:e.id,date:String(e.values.dueOn),label:c.values.owner+' · '+c.values.contact,source:String(e.values.reason)}];
 }),
 conversations:(events,day)=>events.filter(e=>e.kind==='renewal_conversation').flatMap(e=>{
 const c=events.find(v=>v.id===e.values.contact)!;
 return String(c.values.contactedOn)<=day?[{id:e.id,date:String(c.values.contactedOn),label:c.values.contact+' · '+e.values.discussion,source:String(e.values.source)}]:[];
 }),
 expirations:(events,day)=>events.filter(e=>e.kind==='renewal_notice'&&String(e.values.noticeOn)<=day).flatMap(n=>{
 const v=events.find(e=>e.id===n.values.version)!,t=agreementTerm(events,v);
 if((t.end&&String(t.end.values.endedOn)<=day)||t.versions.some(e=>e.revision>v.revision&&String(e.values.authorizedOn)<=day))return [];
 const contacts=events.filter(e=>e.kind==='renewal_contact'&&e.values.notice===n.id&&String(e.values.contactedOn)<=day);
 const contact=contacts.at(-1),intent=contact&&events.findLast(e=>e.kind==='renewal_intent'&&e.values.contact===contact.id&&String(e.values.decidedOn)<=day);
 if(intent?.values.outcome==='Declines renewal')return [];
 const owner=String(intent?.values.owner||contact?.values.owner||n.values.owner),draft=events.find(e=>e.id===v.values.agreement)!;
 return [{id:n.id,date:String(t.terms.values.endsOn),label:owner+' · '+draft.values.reference,source:n.values.source+' · Notice due '+n.values.noticeOn}];
 }),
 inspectionvisits:(events,day)=>events.filter(e=>e.kind==='inspection_visit_brief'&&String(e.values.assignedOn)<=day).map(e=>{
 const t=events.find(v=>v.id===e.values.terms)!,c=events.find(v=>v.id===t.values.coverage)!,visit=events.find(v=>v.id===e.values.visit)!;
 return {id:e.id,date:inspectionDue(t,Number(e.values.cycle)),label:c.values.reference+' · '+t.values.evidence,source:visit.summary+' · '+e.values.owner+' · '+t.values.source};
 }),
 inspections:(events,day)=>events.filter(e=>e.kind==='inspection_interval').flatMap(e=>{
  const coverage=events.find(c=>c.id===e.values.coverage)!,done=new Set<number>();
  for(const p of events.filter(v=>v.kind==='inspection_visit_proof')){
   const b=events.find(v=>v.id===p.values.brief),i=events.find(v=>v.id===p.values.inspection);
   if(b?.values.terms===e.id&&i&&String(i.values.inspectedOn)<=day)done.add(Number(b.values.cycle));
  }
  let cycle=1;while(done.has(cycle))cycle++;const due=inspectionDue(e,cycle);
  if(due>day||due>String(coverage.values.endsOn))return [];
  return [{id:e.id,date:due,label:'Inspection due · '+coverage.values.reference,source:e.values.source+' · '+e.values.evidence}];
 }),
 classification:(events,day)=>events.filter(e=>e.kind==='service_classification'&&String(e.values.decidedOn)<=day).map(e=>({
 id:e.id,date:String(e.values.decidedOn),label:e.values.disposition+' · '+events.find(v=>v.id===e.values.visit)?.summary,source:String(e.values.source)
})),
 repeat:(events,day)=>events.filter(e=>e.kind==='repeat_service'&&String(e.values.returnedOn)<=day).map(e=>({id:e.id,label:e.summary!,date:String(e.values.returnedOn),source:String(e.values.source)})),
};
export function sectionReview(section:Row,events:SectionEvent[],kind:string,day:string,after:unknown,revision:unknown){
 if(!Object.hasOwn(reviews,kind)||!isoDate(day))throw new ApiError('INVALID_REQUEST',400,'Select a service report and calendar date.');
 if(revision!==undefined&&String(section.revision)!==revision)throw new ApiError('CONFLICT',409,'The section changed. Reopen its activity report.');
 const rows=reviews[kind]!(events,day).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
 const index=after===undefined?-1:rows.findIndex(r=>r.id===after);
 if(after!==undefined&&(index<0||revision===undefined))throw new ApiError('INVALID_REQUEST',400,'Refresh this section activity report.');
 const items=rows.slice(index+1,index+26);return {sectionId:section.id,revision:section.revision,kind,day,total:rows.length,items,next:rows.length>index+26?items.at(-1)!.id:null};
}