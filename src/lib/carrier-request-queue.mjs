import {editionDigest} from './supplement-package-editions.mjs';

const uuid=v=>typeof v==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
const positive=v=>Number.isSafeInteger(v)&&v>0;
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
export function requestQueuePath(filters,cursor,limit){
  const q=new URLSearchParams({submissionStatus:filters.status,due:filters.due,limit:String(limit)});
  if(filters.due==='through')q.set('dueThrough',filters.through);
  if(cursor)q.set('cursor',cursor);
  return '/v1/supplements/open-information-requests?'+q;
}
export function verifyRequestPage(page,filters,branches,limit,cursor){
  const invalid=()=>{throw Error('The information request list could not be verified. Refresh and try again.');};
  if(!Array.isArray(page?.items)||page.items.length>limit||page.nextCursor!==null&&(!page.items.length||typeof page.nextCursor!=='string'||!page.nextCursor||
    page.nextCursor===cursor))invalid();
  let previous='';const ids=new Set();
  for(const r of page.items){
    if(!r||!uuid(r.id)||ids.has(r.id)||!positive(r.revision)||!editionDigest(r.sha256)||!positive(r.correspondenceRevision)||r.correspondenceRevision<r.revision||
      !editionDigest(r.correspondenceSha256)||!day(r.observedDate)||typeof r.sourceReference!=='string'||!r.sourceReference||typeof r.note!=='string'||
      !uuid(r.job?.id)||!branches.includes(r.job.branchId)||typeof r.job.number!=='string'||typeof r.job.name!=='string'||typeof r.job.state!=='string'||
      !uuid(r.claim?.id)||typeof r.claim.carrier!=='string'||typeof r.claim.claimReference!=='string'||!uuid(r.supplement?.id)||typeof r.supplement.title!=='string'||
      !uuid(r.submission?.id)||!editionDigest(r.submission.sha256)||!positive(r.submission.editionRevision)||!uuid(r.submission.editionId)||
      !day(r.submission.submittedDate)||r.observedDate<r.submission.submittedDate||typeof r.submission.submissionReference!=='string'||!r.submission.submissionReference||
      !['active','withdrawn'].includes(r.submission.status)||typeof r.submission.timeZone!=='string'||!r.submission.timeZone||
      filters.status!=='all'&&r.submission.status!==filters.status||r.dueDate!==null&&(!day(r.dueDate)||r.dueDate<r.observedDate)||
      filters.due==='through'&&(!r.dueDate||r.dueDate>filters.through)||filters.due==='undated'&&r.dueDate!==null)invalid();
    const key=(r.dueDate??'9999-99-99')+r.id.toLowerCase();
    if(key<=previous)invalid();
    previous=key;ids.add(r.id);
  }
  return page;
}
