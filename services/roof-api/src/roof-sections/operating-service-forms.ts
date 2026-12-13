import {agreementTerm,termCovers,sameText} from './agreement-scope.js';
import {inspectionDue} from './section-review.js';
import type {SectionForm} from './forms.js';
export const operatingSectionActions:SectionForm[]=[
{
 kind:'visit_cadence',title:'Set the first recurring service date',group:'Agreement visits',requires:['agreement_start'],
 fields:[{key:'version',label:'Authorized service term',type:'event-reference',required:true,referenceKinds:['agreement_start','agreement_change','agreement_renew']},
 {"key":"firstDue","label":"First agreed visit date","type":"date","required":true},{"key":"scope","label":"Recurring calendar scope","type":"text","required":true},{"key":"source","label":"Recurring schedule reference","type":"text","required":true}],
 validate(v,h){const version=h.find(e=>e.id===v.version)!;
  if(!termCovers(h,version,v.firstDue))return 'The first recurring visit must be covered by that term.';
  if(h.some(e=>e.kind==='visit_cadence'&&e.values.version===v.version&&sameText(e.values.scope,v.scope)))return 'This recurring scope already has an anchor date.';}
},
{
 kind:'visit_repair_outcome',title:'Record service visit repair outcome',group:'Inspection and repairs',requires:['service_link'],
 fields:[{"key":"visit","label":"Linked repair visit","type":"event-reference","required":true,"referenceKind":"service_link"},{"key":"completedOn","label":"Visit outcome date","type":"date","required":true},{"key":"source","label":"Field completion reference","type":"text","required":true},
 {key:'outcome',label:'Field outcome',type:'choice',required:true,options:['Completed','Unfinished']}],
 validate(v,h){const previous=h.findLast(e=>e.kind==='visit_repair_outcome'&&e.values.visit===v.visit);if(previous&&(previous.values.outcome==='Completed'||String(v.completedOn)<String(previous.values.completedOn)))return 'Select an unfinished visit and a date on or after its previous report.';}
},
{
 kind:'uncovered_service_quote',title:'Record a quote for uncovered service',group:'Warranty',requires:['coverage_response'],
 fields:[{"key":"response","label":"Coverage decision","type":"event-reference","required":true,"referenceKind":"coverage_response"},{"key":"number","label":"Quote number","type":"text","required":true},{"key":"issuedOn","label":"Quote date","type":"date","required":true},{"key":"scope","label":"Quoted uncovered work","type":"textarea","required":true},{"key":"source","label":"Issued quote evidence","type":"text","required":true}],
 validate(v,h){const d=h.find(e=>e.id===v.response)!;
  if(!['Denied','Partially accepted'].includes(String(d.values.decision))||h.filter(e=>e.kind==='coverage_response'&&e.values.claim===d.values.claim).at(-1)?.id!==d.id)return 'Select the current denied or partially accepted coverage decision.';
  if(String(v.issuedOn)<String(d.values.respondedOn)||h.some(e=>e.kind==='uncovered_service_quote'&&String(e.values.number).toLowerCase()===String(v.number).toLowerCase()))return 'Enter a unique quote number dated on or after the coverage decision.';
 }
},{
 kind:'uncovered_quote_acceptance',title:'Record acceptance of the uncovered service quote',group:'Warranty',requires:['uncovered_service_quote'],
 fields:[{"key":"quote","label":"Issued uncovered quote","type":"event-reference","required":true,"referenceKind":"uncovered_service_quote"},{"key":"acceptedOn","label":"Customer acceptance date","type":"date","required":true},{"key":"customer","label":"Accepting customer representative","type":"text","required":true},{"key":"source","label":"Signed customer acceptance reference","type":"text","required":true}],
 validate(v,h){const q=h.find(e=>e.id===v.quote)!,d=h.find(e=>e.id===q.values.response)!;
  if(h.filter(e=>e.kind==='coverage_response'&&e.values.claim===d.values.claim).at(-1)?.id!==d.id)return 'Review the updated coverage decision before recording quote acceptance.';
  if(String(v.acceptedOn)<String(q.values.issuedOn)||h.some(e=>e.kind==='uncovered_quote_acceptance'&&e.values.quote===q.id))return 'This quote must receive one acceptance on or after issue.';}
},
{
 kind:'undecided_followup',title:'Schedule an undecided renewal follow-up',group:'Renewal follow-up',requires:['renewal_conversation'],
 fields:[{"key":"conversation","label":"Renewal discussion","type":"event-reference","required":true,"referenceKind":"renewal_conversation"},{"key":"scheduledOn","label":"Follow-up scheduled on","type":"date","required":true},{"key":"dueOn","label":"Follow-up due","type":"date","required":true},{"key":"reason","label":"Next action and reason","type":"text","required":true}],
 validate(v,h){
  const note=h.find(e=>e.id===v.conversation)!,c=h.find(e=>e.id===note.values.contact)!,n=h.find(e=>e.id===c.values.notice)!,version=h.find(e=>e.id===n.values.version)!;
  const term=agreementTerm(h,version);
  if(term.end||term.versions.at(-1)?.id!==version.id||h.some(e=>e.kind==='renewal_intent'&&e.values.contact===c.id)||
    h.findLast(e=>e.kind==='renewal_contact'&&e.values.notice===n.id)?.id!==c.id)return 'This renewal no longer awaits that contact’s decision.';
  const prior=h.findLast(e=>e.kind==='undecided_followup'&&e.values.conversation===note.id);
  if(String(v.scheduledOn)<String(prior?.values.scheduledOn??c.values.contactedOn)||String(v.dueOn)<String(v.scheduledOn))return 'The follow-up must respect the discussion and scheduling dates.';
 }
},
{
 kind:'renewal_conversation',title:'Save renewal conversation notes',group:'Renewal follow-up',requires:['renewal_contact'],
 fields:[{"key":"contact","label":"Completed renewal contact","type":"event-reference","required":true,"referenceKind":"renewal_contact"},{"key":"discussion","label":"Customer discussion","type":"textarea","required":true},{"key":"source","label":"Conversation evidence","type":"text","required":true}],
 validate(v,h){const c=h.find(e=>e.id===v.contact)!;
  if(c.values.outcome!=='Reached representative')return 'A two-way conversation requires a reached representative.';
  if(h.some(e=>e.kind==='renewal_conversation'&&e.values.contact===v.contact))return 'This conversation was already documented.';}
},
{
 kind:'inspection_visit_brief',title:'Prepare a warranty inspection visit',group:'Warranty',requires:['inspection_interval','service_link'],fields:[{"key":"terms","label":"Reviewed inspection interval","type":"event-reference","required":true,"referenceKind":"inspection_interval"},{"key":"visit","label":"Linked service visit","type":"event-reference","required":true,"referenceKind":"service_link"},{"key":"cycle","label":"Inspection occurrence","type":"integer","required":true,"min":1,"max":1825},{"key":"assignedOn","label":"Visit brief date","type":"date","required":true},{"key":"owner","label":"Inspection lead","type":"text","required":true}],
 validate(v,h){
  const t=h.find(e=>e.id===v.terms)!,c=h.find(e=>e.id===t.values.coverage)!;
  if(inspectionDue(t,Number(v.cycle))>String(c.values.endsOn)||String(v.assignedOn)<String(c.values.startsOn))return 'Choose a covered inspection occurrence.';
  if(h.some(e=>e.kind==='inspection_visit_brief'&&e.values.terms===v.terms&&e.values.cycle===v.cycle))return 'This inspection occurrence already has a service brief.';
 },summarize(v,h){const t=h.find(e=>e.id===v.terms)!,c=h.find(e=>e.id===t.values.coverage)!;return 'Coverage '+c.values.reference+' · '+t.values.evidence;}
},{
 kind:'inspection_visit_proof',title:'Record evidence from the warranty inspection visit',group:'Warranty',requires:['inspection_visit_brief','section_inspection'],fields:[{"key":"brief","label":"Warranty inspection visit brief","type":"event-reference","required":true,"referenceKind":"inspection_visit_brief"},{"key":"inspection","label":"Recorded section inspection","type":"event-reference","required":true,"referenceKind":"section_inspection"},{"key":"evidence","label":"Completed inspection evidence reference","type":"text","required":true}],
 validate(v,h){const brief=h.find(e=>e.id===v.brief)!,inspection=h.find(e=>e.id===v.inspection)!;
  if(inspection.values.extent!=='Fully inspected'||String(inspection.values.inspectedOn)<String(brief.values.assignedOn))return 'Select a completed inspection performed after the brief was assigned.';
  if(h.some(e=>e.kind==='inspection_visit_proof'&&(e.values.brief===v.brief||e.values.inspection===v.inspection)))return 'The brief or inspection already has retained proof.';}
},
{
 kind:'inspection_interval',title:'Record a warranty inspection interval',group:'Warranty',requires:['coverage_record'],fields:[{"key":"coverage","label":"Section warranty terms","type":"event-reference","required":true,"referenceKind":"coverage_record"},{"key":"anchor","label":"Inspection interval start","type":"date","required":true},{"key":"days","label":"Days between required inspections","type":"integer","required":true,"min":1,"max":1825},{"key":"evidence","label":"Evidence required on site","type":"textarea","required":true},{"key":"source","label":"Reviewed inspection terms","type":"text","required":true}],
 validate(v,h){
  const coverage=h.find(e=>e.id===v.coverage)!;
  if(String(v.anchor)<String(coverage.values.startsOn)||String(v.anchor)>String(coverage.values.endsOn))return 'The interval must start within the selected coverage term.';
  if(h.some(e=>e.kind==='inspection_interval'&&e.values.coverage===v.coverage))return 'An inspection interval is already recorded for this coverage.';
 }
},
{
 kind:'service_classification',title:'Classify the service visit',group:'Inspection and repairs',requires:['service_link'],
 fields:[
 {key:'visit',label:'Linked service visit',type:'event-reference',referenceKind:'service_link',required:true},
 {key:'disposition',label:'Visit classification',type:'choice',options:['Callback','New paid service'],required:true},
 {key:'decidedOn',label:'Decision date',type:'date',datePolicy:'observed',required:true},
 {key:'source',label:'Callback evidence or paid service authorization',type:'text',required:true}],
 validate(v,h){
  if(h.some(e=>e.kind==='service_classification'&&e.values.visit===v.visit))return 'This visit already has a recorded classification.';
  const repeat=h.find(e=>e.kind==='repeat_service'&&e.values.returned===v.visit);
  if(v.disposition==='Callback'&&!repeat)return 'Connect the return visit to the earlier ticket first.';
  if(repeat&&String(v.decidedOn)<String(repeat.values.returnedOn))return 'The classification cannot predate the return visit.';
 }
},
{
 kind:'repeat_service',title:'Connect a return visit to an earlier service ticket',group:'Inspection and repairs',requires:['service_link'],fields:[{"key":"earlier","label":"Earlier linked service ticket","type":"event-reference","required":true,"referenceKind":"service_link"},{"key":"returned","label":"Return service ticket","type":"event-reference","required":true,"referenceKind":"service_link"},{"key":"earlierOn","label":"Earlier service date","type":"date","required":true,"datePolicy":"observed"},{"key":"returnedOn","label":"Return service date","type":"date","required":true,"datePolicy":"observed"},{"key":"source","label":"Related visit evidence","type":"text","required":true}],
 validate(v,h){
  if(v.earlier===v.returned||String(v.returnedOn)<String(v.earlierOn))return 'Select distinct service tickets in visit order.';
  const links=h.filter(e=>e.kind==='repeat_service');
  if(links.some(e=>e.values.returned===v.returned))return 'This return visit already points to its earlier ticket.';
  const parents=new Map(links.map(e=>[e.values.returned,e.values.earlier]));let parent=v.earlier;
  while(parents.has(parent)){parent=parents.get(parent)!;if(parent===v.returned)return 'The return would refer back to itself.';}
 },
 summarize(v,h){return String(h.find(e=>e.id===v.returned)?.summary)+' follows '+String(h.find(e=>e.id===v.earlier)?.summary);}
},
];