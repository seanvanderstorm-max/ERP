import {verifySectionEvent} from './roof-sections.mjs';

export const reportId=v=>typeof v==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(v);
const invalid=()=>{throw Error('The roof report page changed. Refresh and try again.');};
export function verifyReportPage(page,limit,cursor){
  if(!Array.isArray(page?.items)||page.items.length>limit||
    page.nextCursor!==null&&(typeof page.nextCursor!=='string'||!page.nextCursor||page.nextCursor===cursor||!page.items.length))invalid();
}
export async function verifyTimeline(page,job,kind,sectionId,limit,cursor){
  verifyReportPage(page,limit,cursor);
  let prior=null;
  for(const row of page.items){
    const e=row.event;
    if(!e||!reportId(row.sectionId)||row.propertyId!==job.propertyId||row.branchId!==job.branchId||
      !row.sectionName||!Number.isSafeInteger(row.sectionNumber)||row.sectionNumber<1||!row.sourceJobNumber||
      row.sourceJobId!==e.jobId||kind!=='all'&&e.kind!==kind||sectionId&&sectionId!==row.sectionId||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(e.createdAt))invalid();
    await verifySectionEvent(e,row.sectionId);
    const position=e.createdAt+e.id;
    if(prior!==null&&position>=prior)invalid();
    prior=position;
  }
}

export const obligationKinds={visit:'Agreement visit',followup:'Visit follow-up',drainage:'Drainage maintenance',condition:'Condition review'};
export const dueLabels={overdue:'Overdue',today:'Due on selected date',upcoming:'Upcoming'};
const calendarDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
export function verifyObligations(page,ctx,{asOf,kind,due},limit,cursor){
  verifyReportPage(page,limit,cursor);
  if(page.asOf!==asOf||!calendarDate(asOf))invalid();
  let previous='';
  for(const row of page.items){
    if(!['obligationId','sourceEventId','sectionId','sourceJobId','viewJobId','propertyId','branchId'].every(k=>reportId(row[k]))||
      !ctx.branchIds.includes(row.branchId)||!Object.hasOwn(obligationKinds,row.kind)||typeof row.viewJobArchived!=='boolean'||
      !row.sectionName||!row.sourceJobNumber||!row.viewJobNumber||!row.summary||
      !Number.isSafeInteger(row.sectionNumber)||row.sectionNumber<1||!/^([a-f0-9]{64})$/.test(row.sourceSha256)||
      !calendarDate(row.dueOn)||!calendarDate(row.originalDueOn)||
      row.dueStatus!==(row.dueOn<asOf?'overdue':row.dueOn===asOf?'today':'upcoming')||
      kind!=='all'&&row.kind!==kind||due!=='all'&&row.dueStatus!==due||
      (row.kind==='visit'?!reportId(row.agreementVersionId):row.agreementVersionId!==null))invalid();
    const position=row.dueOn+row.obligationId;
    if(position<=previous)invalid();previous=position;
  }
}
