import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import type {ServiceEvent,TicketStatus} from './forms.js';
import {latestScheduledVisit} from './schedule.js';

type PrintableTicket={
  id:string;jobId:string;branchId:string;propertyId:string;number:number;revision:number;latestSha256:string;
  status:TicketStatus;effectivePriority:'routine'|'urgent';intake:ServiceEvent;
};
type Address={id:string;revision:number;address_line1:string;city:string;state_code:string;postal_code:string};
function requiredText(value:unknown){
  if(typeof value!=='string'||!value.trim())throw new ApiError('SERVICE_TICKET_INTEGRITY',503,'A work order source could not be verified.');
  return value;
}
export function serviceWorkOrder(ticket:PrintableTicket,jobNumber:string,jobRevision:number,address:Address,history:ServiceEvent[]){
  const last=history.at(-1);
  if(last?.sha256!==ticket.latestSha256||last?.revision!==ticket.revision||history[0]?.sha256!==ticket.intake.sha256||address.id!==ticket.propertyId)
    throw new ApiError('SERVICE_TICKET_INTEGRITY',503,'The work order history could not be verified.');
  const scope=history.findLast(e=>e.kind==='scope');
  const authorization=scope&&history.findLast(e=>e.kind==='authorization'&&e.values.scope===scope.id);
  const approved=scope&&authorization?.values.decision==='Authorized'?scope:null;
  const access=history.findLast(e=>e.kind==='access'),assignment=history.findLast(e=>e.kind==='assignment');
  const visit=latestScheduledVisit(history),weather=history.findLast(e=>e.kind==='weather_hold'||e.kind==='weather_release');
  // Only fields explicitly intended for the crew belong in this projection.
  const workOrder={jobNumber,ticketNumber:ticket.number,subject:requiredText(ticket.intake.values.subject),status:ticket.status,effectivePriority:ticket.effectivePriority,
    serviceAddress:{addressLine1:requiredText(address.address_line1),city:requiredText(address.city),stateCode:requiredText(address.state_code),postalCode:requiredText(address.postal_code)},
    assignedTechnician:assignment?requiredText(assignment.values.technician):null,visitOn:visit?requiredText(visit.values.visitOn):null,
    visitWindow:visit?.values.window===undefined?null:requiredText(visit.values.window),onHold:weather?.kind==='weather_hold',
    entry:access?requiredText(access.values.entry):null,parking:access?requiredText(access.values.parking):null,
    authorizedScope:approved?{area:requiredText(approved.values.area),work:requiredText(approved.values.work),targetOn:requiredText(approved.values.targetOn)}:null};
  const binding={jobId:ticket.jobId,ticketId:ticket.id,branchId:ticket.branchId,ticketRevision:ticket.revision,ticketSha256:ticket.latestSha256,
    jobRevision,propertyId:ticket.propertyId,propertyRevision:address.revision};
  return {workOrder,binding,sha256:proposalHash({workOrder,binding})};
}
