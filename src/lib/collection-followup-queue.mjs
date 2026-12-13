import {money,uid,validPin} from './collection-applications.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';

export const queueKinds={dispute:'Dispute follow-ups',promise:'Payment promises',mortgage_case:'Mortgage cases',depreciation:'Depreciation files'};
export const queueStatuses={due_or_overdue:'Due or overdue',due_today:'Due on comparison date',overdue:'Overdue',upcoming:'Upcoming',all:'All due dates'};
export const queueActions={dispute_followup:'Dispute follow-up',promise_due:'Promise due',mortgage_document:'Lender document',mortgage_inspection:'Lender inspection',depreciation_deadline:'Carrier filing deadline',depreciation_deficiency:'Carrier deficiency'};
const kinds={dispute_followup:'dispute',promise_due:'promise',mortgage_document:'mortgage_case',mortgage_inspection:'mortgage_case',depreciation_deadline:'depreciation',depreciation_deficiency:'depreciation'};
export const followupQueuePath='/v1/collections/follow-up-queue';
export function allowedQueueKinds(ctx){
  if(!ctx.branchIds.length||!['jobs:read','claim-collections:read'].every(g=>ctx.grants.includes(g)))return [];
  return [...(ctx.grants.includes('billing:read')?['dispute','promise']:[]),...(ctx.grants.includes('claims:read')?['mortgage_case','depreciation']:[])];
}
export function queueSourcePath(row){
  const j='/v1/jobs/'+row.jobId,c='/v1/claims/'+row.claimId;
  switch(row.kind){case 'dispute':return j+'/collection-disputes/'+row.recordId;case 'promise':return j+'/collection-promises/'+row.recordId;
    case 'depreciation':return c+'/depreciation-file';case 'mortgage_case':return c+'/held-checks/'+row.recordId+'/mortgage-case';default:return null;}
}
const text=v=>typeof v==='string'&&v.trim().length>0;
export function validQueueRow(row,f){
  if(!row||!uid(row.jobId)||!text(row.jobName)||!text(row.jobNumber)||!uid(row.recordId)||!uid(row.actionId)||!validPin(row.source)||!Object.hasOwn(queueActions,row.actionKind)||
    kinds[row.actionKind]!==row.kind||f.kind!=='all'&&f.kind!==row.kind||!validDueDate(row.dueDate)||!text(row.title)||
    !(row.ownerName===null||text(row.ownerName))||!(row.sourceReference===null||text(row.sourceReference))||!(row.amountCents===null||money(row.amountCents))||
    (['dispute','promise'].includes(row.kind)?row.claimId!==null:!uid(row.claimId))||row.apiPath!==queueSourcePath(row)||row.branchId&&row.branchId!==f.branchId)return false;
  if(row.kind==='promise'&&(row.matchedCents!==undefined||row.promisedCents!==undefined)&&
    (!money(row.matchedCents)||!money(row.promisedCents)||!money(row.amountCents)||BigInt(row.matchedCents)+BigInt(row.amountCents)!==BigInt(row.promisedCents)))return false;
  const days=(Date.parse(f.asOfDate+'T00:00:00Z')-Date.parse(row.dueDate+'T00:00:00Z'))/86400000,expected=days===0?'due_today':days>0?'overdue':'upcoming';
  return row.status===expected&&row.daysOverdue===Math.max(0,days)&&(f.status==='all'||f.status===row.status||f.status==='due_or_overdue'&&row.status!=='upcoming');
}
export function verifyQueuePage(r,f,limit,after,ctx){
  if(!r||r.financialEffect!=='none'||!['branchId','asOfDate','status','kind'].every(k=>r[k]===f[k])||r.owner!==(f.owner||null)||!ctx.branchIds.some(id=>id.toLowerCase()===f.branchId)||
    !Array.isArray(r.availableKinds)||r.availableKinds.some(k=>!allowedQueueKinds(ctx).includes(k))||!Array.isArray(r.items)||r.items.length>limit||
    !(r.nextCursor===null||text(r.nextCursor)&&r.nextCursor!==after&&r.items.length))return false;
  const ids=new Set();let prior='';
  for(const row of r.items){if(!validQueueRow(row,f)||!r.availableKinds.includes(row.kind))return false;
    const key=[row.dueDate,row.kind,row.jobId,row.recordId,row.actionId].join('|');if(ids.has(key)||key<=prior)return false;ids.add(key);prior=key;
  }
  return true;
}
