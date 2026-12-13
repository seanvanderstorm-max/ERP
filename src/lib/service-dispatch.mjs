import {sameReviewScope} from './claim-contract-review.mjs';
import {submissionCalendarDate} from './supplement-submission.mjs';

const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const positive=n=>Number.isSafeInteger(n)&&n>0;
const text=v=>typeof v==='string'&&v.trim().length>0;
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
const fail=()=>{throw Error('The dispatch page could not be verified. Refresh and try again.');};
export const dueSources={intake:'Intake follow-up',callback:'Customer callback',reopen:'Reopening follow-up',weather_hold:'Weather hold check'};
export const visitSources={appointment:'Scheduled visit',rebook:'Rebooked visit',return_visit:'Return visit',weather_release:'Visit after weather release'};
export const dispatchFilters=(now=Date.now())=>({status:'open',priority:'all',hold:'all',due:'all',asOf:submissionCalendarDate(now,'America/Chicago')});
export function dispatchQuery(filters,cursor=null,limit=25){
  const query=new URLSearchParams({...filters,limit:String(limit)});
  if(cursor)query.set('cursor',cursor);
  return '/v1/service-dispatch?'+query;
}
export function loadDispatchPage(api,filters,cursor,limit,search,signal){
  if(!search)return api.request(dispatchQuery(filters,cursor,limit),{signal});
  const payload={...filters,q:search,limit:String(limit)};
  if(cursor)payload.cursor=cursor;
  return api.mutate('/v1/service-dispatch/search',{payload,signal});
}
export async function confirmDispatchScope(api,ctx,signal){
  if(!sameReviewScope(ctx,await api.session({signal}))){
    const error=Error('Workspace access changed. Reopen dispatch.');error.status=403;throw error;
  }
}
export function checkedDispatchPage(page,filters,cursor,limit,ctx){
  if(!page||page.asOf!==filters.asOf||!day(page.asOf)||!Array.isArray(page.items)||page.items.length>limit||
    page.nextCursor!==null&&(!text(page.nextCursor)||page.nextCursor===cursor||!page.items.length))fail();
  const ids=new Set();let previous='';
  for(const row of page.items){
    if(!row||!uuid(row.ticketId)||!uuid(row.jobId)||!ctx.branchIds.includes(row.branchId)||ids.has(row.ticketId)||!positive(row.ticketNumber)||
      !positive(row.revision)||!text(row.jobNumber)||!text(row.jobName)||!text(row.subject)||!/^[a-f0-9]{64}$/.test(row.latestSha256)||
      !['open','closed'].includes(row.status)||!['urgent','routine'].includes(row.effectivePriority)||typeof row.onHold!=='boolean'||
      row.assignee!==null&&!text(row.assignee)||row.dueOn!==null&&!day(row.dueOn)||row.visitOn!==null&&!day(row.visitOn)||
      row.maintenanceOn!==null&&!day(row.maintenanceOn)||row.visitWindow!==null&&!text(row.visitWindow)||
      row.dueSource!==null&&!Object.hasOwn(dueSources,row.dueSource)||row.visitSource!==null&&!Object.hasOwn(visitSources,row.visitSource))fail();
    if((row.dueOn===null)!==(row.dueSource===null)||row.status==='closed'&&row.dueOn!==null||
      filters.status!=='all'&&row.status!==filters.status||filters.priority!=='all'&&row.effectivePriority!==filters.priority||
      filters.hold!=='all'&&row.onHold!==(filters.hold==='held')||
      filters.due==='undated'&&(row.status!=='open'||row.dueOn!==null)||filters.due==='today'&&row.dueOn!==page.asOf||
      filters.due==='upcoming'&&(!row.dueOn||row.dueOn<=page.asOf)||filters.due==='overdue'&&(!row.dueOn||row.dueOn>=page.asOf))fail();
    const order=(row.dueOn??'9999-99-99')+row.ticketId.toLowerCase();
    if(order<=previous)fail();
    previous=order;ids.add(row.ticketId);
  }
  return page;
}
