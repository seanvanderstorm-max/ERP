import {validDueDate} from './claim-worksheet-questions.mjs';
import {digest,same,validPin} from './collection-applications.mjs';
import {inventoryPath,verifiedCostRow} from './wip-cost-inventory.mjs';
import {signedCents} from './wip-price-bridge.mjs';

export const cutoffCostPath=(job,cutoff)=>inventoryPath(job,cutoff)+'/cutoff-exceptions';
export const cutoffStatuses={earlier_service:'Earlier service',unknown_service_date:'Service date unknown',conflicting_evidence:'Conflicting evidence'};
function datedPeriod(date,period){return date===null?period===null:validDueDate(date)&&period===date.slice(0,7);}
function validRow(v,job,cutoff,through){
  if(!v||!digest(v.key)||!Object.hasOwn(cutoffStatuses,v.status)||!Array.isArray(v.reports)||!v.reports.length||
    !v.reports.every(s=>verifiedCostRow(s,job,through)&&s.economicKey===v.key&&s.accountingDate>cutoff)||
    !datedPeriod(v.accountingDate,v.accountingPeriod)||!datedPeriod(v.serviceDate,v.servicePeriod))return false;
  const selected=v.selectedInCutoff;if(selected!==null&&(!validPin(selected.inventory)||selected.inventory.apiPath!==inventoryPath(job,cutoff)+'/revisions/'+selected.inventory.revision||!signedCents(selected.amountCents)))return false;
  if(v.status==='conflicting_evidence')return v.source===null&&v.amountCents===null&&v.bookStatus===null;
  if(!v.source||!v.reports.some(s=>same(s,v.source))||v.source.amountCents!==v.amountCents||v.source.bookStatus!==v.bookStatus||v.accountingDate!==v.source.accountingDate||v.accountingDate<=cutoff)return false;
  return v.status==='earlier_service'?validDueDate(v.serviceDate)&&v.serviceDate<=cutoff&&v.reports.some(s=>s.serviceDate===v.serviceDate):v.serviceDate===null;
}
export function validCutoffPage(r,job,cutoff,through,after,limit){
  if(r?.jobId!==job.id||r.cutoff!==cutoff||r.throughDate!==through||!validDueDate(through)||through<cutoff||r.financialEffect!=='none'||!Array.isArray(r.items)||r.items.length>limit||
    !['native','external'].every(k=>['available','restricted'].includes(r.scope?.[k])))return false;
  const t=r.totals;if(!t||!['earlierServiceCount','unknownServiceDateCount','conflictingEvidenceCount'].every(k=>Number.isSafeInteger(t[k])&&t[k]>=0)||
    !signedCents(t.externallyRecordedCents)||!signedCents(t.nativeOnlyCents))return false;
  let last=after;
  for(const v of r.items){if(!validRow(v,job,cutoff,through)||last&&v.key<=last)return false;last=v.key;}
  if(r.nextAfterKey!==null&&(!r.items.length||r.nextAfterKey!==last))return false;
  if(after===null&&r.nextAfterKey===null){
    const counted={earlier_service:0,unknown_service_date:0,conflicting_evidence:0};let external=0n,native=0n;
    for(const v of r.items){counted[v.status]++;if(v.status==='earlier_service'){const n=BigInt(v.amountCents);if(v.bookStatus==='externally_recorded')external+=n;else native+=n;}}
    if(counted.earlier_service!==t.earlierServiceCount||counted.unknown_service_date!==t.unknownServiceDateCount||counted.conflicting_evidence!==t.conflictingEvidenceCount||
      external.toString()!==t.externallyRecordedCents||native.toString()!==t.nativeOnlyCents)return false;
  }
  return true;
}
