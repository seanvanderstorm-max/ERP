import {money,uid,validPin} from './collection-applications.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';

export const exceptionPath='/v1/collections/controller-exceptions';
export const exceptionKinds={stopped_check:'Stopped checks',returned_check:'Bank-returned checks',unmatched_draw_release:'Unmatched draw releases',unmatched_carrier_approval:'Unmatched carrier approvals'};
export const exceptionAmounts={stopped_check:'Disputed held balance',returned_check:'Returned check face',unmatched_draw_release:'Unmatched release',unmatched_carrier_approval:'Unmatched carrier approval'};
export function availableExceptionKinds(ctx){
  if(!ctx.branchIds.length||!['jobs:read','claims:read','claim-collections:read'].every(g=>ctx.grants.includes(g)))return [];
  return Object.keys(exceptionKinds).filter(k=>k!=='unmatched_carrier_approval'||['cash:read','billing:read'].every(g=>ctx.grants.includes(g)));
}
export function exceptionSourcePath(row){
  const base='/v1/claims/'+row.claimId;
  if(row.kind==='unmatched_carrier_approval')return base+'/depreciation-file';
  const held=base+'/held-checks/'+row.recordId;
  return row.kind==='returned_check'?held:held+'/mortgage-case';
}
const text=v=>typeof v==='string'&&Boolean(v.trim());
export function verifyExceptionPage(r,f,limit,after,ctx){
  const allowed=availableExceptionKinds(ctx);
  if(!r||r.branchId!==f.branchId||r.kind!==f.kind||r.financialEffect!=='none'||!ctx.branchIds.some(k=>k.toLowerCase()===f.branchId)||
    !Array.isArray(r.availableKinds)||r.availableKinds.some(k=>!allowed.includes(k))||new Set(r.availableKinds).size!==r.availableKinds.length||
    !Array.isArray(r.items)||r.items.length>limit||!(r.nextCursor===null||text(r.nextCursor)&&r.items.length>0&&r.nextCursor!==after))return false;
  let last=null;
  for(const row of r.items){
    if(!row||!r.availableKinds.includes(row.kind)||f.kind!=='all'&&row.kind!==f.kind||![row.jobId,row.claimId,row.recordId,row.actionId].every(uid)||
      ![row.title,row.jobNumber,row.jobName].every(text)||!(row.sourceReference===null||text(row.sourceReference))||!validPin(row.source)||row.actionId!==row.source.id||
      !validDueDate(row.sourceDate)||!money(row.amountCents)||row.amountCents==='0'||row.apiPath!==exceptionSourcePath(row)||row.branchId&&row.branchId!==f.branchId)return false;
    const key=[row.kind,row.jobId,row.recordId,row.actionId].join('|');
    if(last&&(row.sourceDate>last.date||row.sourceDate===last.date&&key<=last.key))return false;
    last={date:row.sourceDate,key};
  }
  return true;
}
