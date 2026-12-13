import {digest,money,same,uid,validPin} from './collection-applications.mjs';
import {retainedInvoice,retainedPayer,validJobCollectionPage} from './collection-disputes.mjs';
import {validPromiseTerms} from './collection-promises.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
import {submissionCalendarDate} from './supplement-submission.mjs';

export const promiseStatusNames={not_yet_recorded:'Not yet recorded',not_yet_promised:'Not yet promised',open:'Open',due_today:'Due today',overdue:'Overdue',fulfilled:'Fulfilled',voided:'Voided'};
export const promiseDateBases={source_dates:'Source dates',recorded_by_day:'Recorded by end of day'};
export const promiseDay=(ms=Date.now())=>submissionCalendarDate(ms,'America/Chicago');
function daysBetween(first,second){return (Date.parse(second+'T00:00:00Z')-Date.parse(first+'T00:00:00Z'))/86400000;}
export function dateQuery(date,basis,today=promiseDay()){
  if(!validDueDate(date)||date>today||!Object.hasOwn(promiseDateBases,basis))throw Error('Choose an actual date through today and its evidence basis.');
  return new URLSearchParams({asOfDate:date,basis});
}
export function applyThrough(q,revision,sha256){
  if(typeof revision!=='string'||!/^[1-9]\d*$/.test(revision)||!Number.isSafeInteger(Number(revision))||!digest(sha256))throw Error('Enter the saved history revision and its full SHA-256.');
  q.set('throughRevision',revision);q.set('throughSha256',sha256);return q;
}
export function validPromiseAsOf(v,job,request){
  const r=v?.report;if(!r||r.format!=='roofus-promise-as-of-v1'||r.timeZone!=='America/Chicago'||r.financialEffect!=='none'||!digest(r.sha256)||r.jobId!==job.id||!uid(r.promiseId)||request.id&&r.promiseId!==request.id||
    !validDueDate(r.asOfDate)||r.asOfDate!==request.date||r.basis!==request.basis||!Object.hasOwn(promiseDateBases,r.basis)||!Object.hasOwn(promiseStatusNames,r.status)||
    !validPin(v.through)||!validPin(v.latest)||v.through.revision>v.latest.revision||v.through.revision===v.latest.revision&&!same(v.through,v.latest)||
    request.pin&&(Number(request.pin.revision)!==v.through.revision||request.pin.sha256!==v.through.sha256)||!Array.isArray(r.matches)||!money(r.matchedCents)||!money(r.remainingCents)||
    !money(r.excessMatchedCents)||!Number.isSafeInteger(r.overdueDays)||r.overdueDays<0)return false;
  if(r.status==='not_yet_promised'||r.status==='not_yet_recorded')return r.terms===null&&r.invoice===null&&r.payer===null&&r.promisedCents===null&&r.matchedCents==='0'&&r.remainingCents==='0'&&r.excessMatchedCents==='0'&&r.overdueDays===0&&!r.matches.length;
  const t=r.terms;
  if(!retainedInvoice(r.invoice)||!retainedPayer(r.payer)||!validPromiseTerms(t,r.invoice.invoiceDate)||t.promiseDate>r.asOfDate||!validPin(t.event)||t.event.revision>v.through.revision||
    typeof t.actor!=='string'||!t.actor.trim()||!Number.isFinite(Date.parse(t.createdAt))||r.basis==='recorded_by_day'&&promiseDay(Date.parse(t.createdAt))>r.asOfDate||t.promisedCents!==r.promisedCents)return false;
  const seen=new Set();let matched=0n;
  for(const m of r.matches){
    if(!validPin(m?.match)||!validPin(m.terms)||m.match.revision>v.through.revision||m.terms.revision>=m.match.revision||seen.has(m.match.id)||!money(m.amountCents)||m.amountCents==='0'||
      !validDueDate(m.applicationDate)||!validDueDate(m.effectiveDate)||m.applicationDate>m.effectiveDate||m.effectiveDate>r.asOfDate||!['accepted_preparation','externally_recorded'].includes(m.sourceStatus))return false;
    seen.add(m.match.id);matched+=BigInt(m.amountCents);
  }
  if(String(matched)!==r.matchedCents)return false;
  if(r.status==='voided')return r.remainingCents==='0'&&matched===0n&&r.excessMatchedCents==='0'&&r.overdueDays===0;
  const delta=BigInt(t.promisedCents)-matched;
  if(r.remainingCents!==String(delta>0n?delta:0n)||r.excessMatchedCents!==String(delta<0n?-delta:0n))return false;
  const days=daysBetween(t.expectedDate,r.asOfDate),status=r.remainingCents==='0'?'fulfilled':days===0?'due_today':days>0?'overdue':'open';
  return status===r.status&&r.overdueDays===(status==='overdue'?days:0);
}
export async function verifiedPromiseAsOf(v,job,request){
  if(!validPromiseAsOf(v,job,request))return false;
  const {sha256,...facts}=v.report;return await handoffReportHash(facts)===sha256;
}
export async function verifiedPromiseDatePage(v,job,request,after){
  if(v?.asOfDate!==request.date||v?.basis!==request.basis||v?.status!==request.status||!validJobCollectionPage(v,x=>x?.report?.promiseId,after,x=>
    validPromiseAsOf(x,job,request)&&(request.status==='all'||x.report.status===request.status)))return false;
  for(const item of v.items){const {sha256,...facts}=item.report;if(await handoffReportHash(facts)!==sha256)return false;}
  return true;
}
