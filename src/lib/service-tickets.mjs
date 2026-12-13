import {handoffReportHash} from './claim-handoff.mjs';

const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const positive=value=>Number.isSafeInteger(value)&&value>0;
const hash=value=>typeof value==='string'&&/^[a-f\d]{64}$/.test(value);
const invalid=()=>{throw Error('The service ticket could not be verified. Refresh and try again.');};

export function currentTicketPriority(ticket){
  const priority=ticket.effectivePriority??ticket.intake.values.priority;
  if(!['routine','urgent'].includes(priority))invalid();
  return priority;
}

export function ticketValues(form,values){
  const result={};
  for(const field of form.fields){
    const value=values[field.key];
    if(value===undefined||value===''){
      if(field.required)throw Error('Enter '+field.label.toLowerCase()+'.');
      continue;
    }
    if(field.type==='integer'){
      const n=Number(value);
      if(!/^-?\d+$/.test(String(value))||!Number.isSafeInteger(n))throw Error('Enter a whole number for '+field.label.toLowerCase()+'.');
      result[field.key]=n;
    }else result[field.key]=value;
  }
  return result;
}
export function ticketReferences(field,events){
  const allowed=field.referenceKinds??(field.referenceKind?[field.referenceKind]:[]);
  return events.filter(e=>!allowed.length||allowed.includes(e.kind));
}
export async function checkTicketEvent(event,jobId,ticketId){
  if(!event||!uuid(event.id)||event.jobId!==jobId||event.ticketId!==ticketId||!positive(event.revision)||!hash(event.sha256)||
    (event.revision===1?event.previousSha256!==null:!hash(event.previousSha256))||!event.values||typeof event.values!=='object')invalid();
  const {sha256,...source}=event;
  if(await handoffReportHash(source)!==sha256)invalid();
  return event;
}
export async function checkTicket(ticket,job){
  if(!ticket||!uuid(ticket.id)||ticket.jobId!==job.id||ticket.branchId!==job.branchId||!positive(ticket.number)||
    !positive(ticket.revision)||ticket.intake?.kind!=='intake'||ticket.intake.revision!==1||
    ticket.current?.revision!==ticket.revision||ticket.current.sha256!==ticket.latestSha256||ticket.current.status!==ticket.status)invalid();
  currentTicketPriority(ticket);
  await checkTicketEvent(ticket.intake,job.id,ticket.id);
  if(ticket.current.sha256!==ticket.intake.sha256)await checkTicketEvent(ticket.current,job.id,ticket.id);
  return ticket;
}
export async function checkTicketHistory(page,ticket,last){
  let revision=last?last.revision-1:ticket.revision,expected=last?last.previousSha256:ticket.latestSha256;
  if(!Array.isArray(page?.items)||!page.items.length)invalid();
  for(const event of page.items){
    if(event?.revision!==revision||event.sha256!==expected)invalid();
    await checkTicketEvent(event,ticket.jobId,ticket.id);
    expected=event.previousSha256;revision--;
  }
  if(page.nextBeforeRevision!==(revision?revision+1:null))invalid();
  return page;
}
