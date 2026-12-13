import {billingFlags} from './service-position.mjs';

export function checkBillingQueue(page,ctx,{filter,status,cursor,limit}){
  const fail=()=>{throw Error('The service billing queue could not be verified. Refresh the queue.');};
  const uuid=s=>typeof s==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(s);
  const amount=s=>typeof s==='string'&&/^(?:0|-?[1-9]\d*)$/.test(s);
  if(!Array.isArray(page?.items)||page.items.length>limit||page.nextCursor!==null&&
    (typeof page.nextCursor!=='string'||!page.nextCursor||page.nextCursor===cursor||page.items.length===0))fail();
  let previous='';
  for(const row of page.items){
    if(!uuid(row?.ticketId)||!uuid(row.jobId)||!ctx.branchIds.includes(row.branchId)||!row.subject||!row.jobNumber||
      !Number.isSafeInteger(row.ticketNumber)||row.ticketNumber<1||row.ticketId<=previous||
      !['open','closed'].includes(row.status)||status!=='all'&&row.status!==status||!Array.isArray(row.flags)||
      row.flags.some(f=>!Object.hasOwn(billingFlags,f))||filter!=='all'&&!row.flags.includes(filter)||
      !amount(row.totals?.actualCents)||!amount(row.totals.chargeCents))fail();
    previous=row.ticketId;
  }
  return page;
}
