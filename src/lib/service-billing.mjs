import {ticketValues,checkTicketEvent} from './service-tickets.mjs';

const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const positive=value=>Number.isSafeInteger(value)&&value>0;
const invalid=()=>{throw Error('The billing history could not be verified. Refresh the ticket.');};

export const canReadServiceBilling=(ctx,job)=>ctx.branchIds.includes(job.branchId)&&
  ['jobs:read','finance:read','finance:entity','cost:read','billing:read'].every(grant=>ctx.grants.includes(grant));

export function dollarsToCents(input){
  const match=/^(\d+)(?:\.(\d{1,2}))?$/.exec(String(input).trim());
  if(!match)throw Error('Enter a dollar amount with up to two decimal places.');
  const cents=BigInt(match[1])*100n+BigInt((match[2]??'').padEnd(2,'0'));
  if(cents>BigInt(Number.MAX_SAFE_INTEGER))throw Error('The dollar amount is too large.');
  return Number(cents);
}
export function billingDollars(amount){
  const raw=String(amount);
  if(!/^-?\d+$/.test(raw))invalid();
  const n=BigInt(raw),abs=n<0n?-n:n;
  return (n<0n?'−$':'$')+(abs/100n).toLocaleString('en-US')+'.'+String(abs%100n).padStart(2,'0');
}
export function billingValues(form,entries){
  const values={...entries};
  for(const field of form.fields){
    if(!field.key.endsWith('Cents')||values[field.key]===undefined||values[field.key]==='')continue;
    const cents=dollarsToCents(values[field.key]);
    if(cents<(field.min??0)||cents>(field.max??Number.MAX_SAFE_INTEGER))throw Error('Check the amount for '+field.label.toLowerCase()+'.');
    values[field.key]=cents;
  }
  return ticketValues(form,values);
}
export function checkBillingHead(state,ticket){
  if(state?.ticketId!==ticket.id||state.jobId!==ticket.jobId||state.branchId!==ticket.branchId||
    state.ticketRevision!==ticket.revision||state.ticketSha256!==ticket.latestSha256||
    !Number.isSafeInteger(state.revision)||state.revision<0||(state.revision===0?state.latestSha256!==null:!digest(state.latestSha256))||
    !Array.isArray(state.forms)||!Array.isArray(state.allForms))invalid();
  return state;
}
export async function checkBillingEvent(event,state){
  if(!positive(event?.ticketRevision)||event.ticketRevision>state.ticketRevision||!digest(event.ticketSha256)||
    event.ticketRevision===state.ticketRevision&&event.ticketSha256!==state.ticketSha256||
    !event.actor||typeof event.actor!=='string'||!event.kind||Array.isArray(event.values)||
    event.amountCents!==undefined&&!/^(?:0|-?[1-9]\d*)$/.test(event.amountCents))invalid();
  return checkTicketEvent(event,state.jobId,state.ticketId);
}
export async function checkBillingHistory(page,state,last){
  let revision=last?last.revision-1:state.revision,expected=last?last.previousSha256:state.latestSha256;
  if(!Array.isArray(page?.items)||revision>0&&!page.items.length)invalid();
  for(const event of page.items){
    if(!revision||event.revision!==revision||event.sha256!==expected)invalid();
    await checkBillingEvent(event,state);
    expected=event.previousSha256;revision--;
  }
  if(page.nextBeforeRevision!==(revision?revision+1:null))invalid();
  return page;
}
