import {handoffReportHash} from './claim-handoff.mjs';
import {currentTicketPriority} from './service-tickets.mjs';

const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const text=v=>typeof v==='string'&&v.trim().length>0;
const positive=v=>Number.isSafeInteger(v)&&v>0;
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
const fail=()=>{throw Error('The crew work order could not be verified. Refresh and review it before printing.');};
export async function verifyCrewWorkOrder(result,job,ticket){
  const order=result?.workOrder,b=result?.binding;
  if(!exact(order,['jobNumber','ticketNumber','subject','status','effectivePriority','serviceAddress','assignedTechnician','visitOn','visitWindow','onHold','entry','parking','authorizedScope'])||
    !exact(order.serviceAddress,['addressLine1','city','stateCode','postalCode'])||!Object.values(order.serviceAddress).every(text)||
    !exact(b,['jobId','ticketId','branchId','ticketRevision','ticketSha256','jobRevision','propertyId','propertyRevision'])||
    !positive(b.propertyRevision)||b.propertyId!==job.propertyId||b.jobId!==job.id||b.jobId!==ticket.jobId||
    b.branchId!==job.branchId||b.ticketId!==ticket.id||b.jobRevision!==job.revision||job.state==='archived'||order.status!=='open'||
    order.ticketNumber!==ticket.number||order.jobNumber!==job.number||!text(order.subject)||typeof order.onHold!=='boolean'||
    ![order.assignedTechnician,order.visitWindow,order.entry,order.parking].every(v=>v===null||text(v))||
    order.visitOn!==null&&!day(order.visitOn)||order.visitOn===null&&order.visitWindow!==null||
    order.authorizedScope!==null&&(!exact(order.authorizedScope,['area','work','targetOn'])||!text(order.authorizedScope.area)||
      !text(order.authorizedScope.work)||!day(order.authorizedScope.targetOn))||
    typeof result.sha256!=='string'||await handoffReportHash({workOrder:order,binding:b})!==result.sha256)fail();
  if(b.ticketSha256!==ticket.latestSha256||b.ticketRevision!==ticket.revision||order.effectivePriority!==currentTicketPriority(ticket)||
    order.subject!==ticket.intake.values.subject||ticket.status!=='open'){
    const error=Error('The ticket changed. Refresh the work order.');error.status=409;throw error;
  }
  return result;
}
export function crewOrderFields(o){
  const a=o.serviceAddress;
  const fields=[['Job number',o.jobNumber],['Service ticket',String(o.ticketNumber)],['Service address',a.addressLine1+', '+a.city+', '+a.stateCode+' '+a.postalCode],
    ['Reported problem',o.subject],['Response priority',o.effectivePriority==='urgent'?'Urgent':'Routine'],['Weather hold',o.onHold?'On hold':'Clear'],
    ['Assigned technician',o.assignedTechnician??'Unassigned'],['Visit',o.visitOn?[o.visitOn,o.visitWindow].filter(Boolean).join(' · '):'Unscheduled']];
  if(o.entry)fields.push(['Entry point',o.entry]);
  if(o.parking)fields.push(['Parking and staging',o.parking]);
  if(o.authorizedScope)fields.push(['Authorized repair area',o.authorizedScope.area],['Authorized work',o.authorizedScope.work],['Repair target date',o.authorizedScope.targetOn]);
  else fields.push(['Authorized work','No approved repair scope recorded']);
  return fields;
}
