import type {PoolClient} from 'pg';
import {bad,positive,sha,type V} from '../claims/amendment-base.js';
import {proposalHash} from '../proposals/presentation.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {journalPin,journalStamp,promiseTable} from './collection-job-journal.js';
import {promiseHistory} from './collection-promises.js';
import {fileConflict} from './depreciation-errors.js';
import {checklistZone} from './mortgage-checklist.js';
import {sourceDay} from './mortgage-endorsements.js';
import {collectionDue} from './collection-due.js';

export const asOfStatuses=['all','open','due_today','overdue','fulfilled','voided','not_yet_recorded','not_yet_promised'];
export function asOfOptions(q:V){
  const today=calendarDay(new Date().toISOString(),checklistZone),asOfDate=q.asOfDate===undefined?today:sourceDay(q.asOfDate),basis=q.basis??'source_dates';
  if(asOfDate>today||!['source_dates','recorded_by_day'].includes(basis))return bad('Choose a historical business date through today and a valid evidence basis.');
  return {asOfDate,basis};
}
export function cutoffEvent(events:V[],q:V){
  const latest=events[events.length-1]!;
  if(q.throughRevision===undefined&&q.throughSha256===undefined)return latest;
  if(typeof q.throughRevision!=='string'||!/^\d{1,10}$/.test(q.throughRevision)||!positive(Number(q.throughRevision))||!sha(q.throughSha256))return bad('Provide the exact saved cutoff revision and checksum together.');
  const event=events[Number(q.throughRevision)-1];
  if(!event||event.sha256!==q.throughSha256)return fileConflict('This cutoff was not found on this promise.');return event;
}
export function promiseAsOf(events:V[],asOfDate:string,basis:string,through:V=events[events.length-1]!){
  const original=events[0]!,byTerms=new Map<string,V>(),matches=new Map<string,V>();let terms:V|null=null,visible=false,voided=false;
  for(const e of events){
    if(e.revision>through.revision)break;
    const recordDate=calendarDay(e.createdAt,checklistZone);
    if(basis==='recorded_by_day'&&recordDate>asOfDate)continue;
    if(e.action==='record'||e.action==='revise'){
      if(e.action==='record')visible=true;
      const t={...e.data.terms,...journalStamp(e)};byTerms.set(e.sha256,t);
      if(e.data.terms.promiseDate<=asOfDate)terms=t;
    }else if(e.action==='match_promise_receipt'){
      const d=e.data,t=byTerms.get(d.terms.sha256);if(!t)continue;
      const applicationDate=d.application.applicationDate,effectiveDate=applicationDate>t.promiseDate?applicationDate:t.promiseDate;
      if(effectiveDate<=asOfDate)matches.set(d.matchId,{match:journalPin(e),terms:d.terms,amountCents:d.amountCents,applicationDate,effectiveDate,sourceStatus:d.application.sourceStatus});
    }else if(e.action==='void_promise_match'&&recordDate<=asOfDate)matches.delete(e.data.matchId);
    else if(e.action==='void'&&recordDate<=asOfDate)voided=true;
  }
  const entries=terms&&!voided?[...matches.values()]:[],matched=entries.reduce((sum,m)=>sum+BigInt(m.amountCents),0n),amount=BigInt(terms?.promisedCents??'0');
  const remaining=voided||amount<matched?0n:amount-matched;
  let status='not_yet_recorded';
  if(visible&&!terms)status='not_yet_promised';
  const due=terms?collectionDue(terms.expectedDate,asOfDate):null;
  if(due)status=voided?'voided':remaining===0n?'fulfilled':due.status==='upcoming'?'open':due.status;
  const overdueDays=status==='overdue'?due!.daysOverdue:0;
  const facts={format:'roofus-promise-as-of-v1',timeZone:checklistZone,jobId:original.jobId,promiseId:original.promiseId,asOfDate,basis,
    invoice:terms?original.data.invoice:null,payer:terms?original.data.payer:null,terms,status,promisedCents:terms?.promisedCents??null,
    matchedCents:String(matched),remainingCents:String(remaining),excessMatchedCents:matched>amount?String(matched-amount):'0',overdueDays,matches:entries,financialEffect:'none'};
  return {report:{...facts,sha256:proposalHash(facts)},through:journalPin(through),latest:journalPin(events[events.length-1]!)};
}
export async function promiseAsOfPage(c:PoolClient,job:V,asOfDate:string,basis:string,status:string,after:string|null,limit:number){
  if(!asOfStatuses.includes(status))return bad('Choose a valid as-of promise status.');
  const items:ReturnType<typeof promiseAsOf>[]=[],batch=Math.max(25,limit+1);let cursor=after;
  while(items.length<=limit){
    // An account cannot be past due when none of its historical terms had an earlier due date.
    const due=status==='overdue'||status==='due_today';
    const clause=due?" AND EXISTS(SELECT 1 FROM "+promiseTable+" t WHERE t.record_id=r.record_id AND t.action IN ('record','revise') AND t.event#>>'{data,terms,expectedDate}'"+(status==='overdue'?'<':'=')+'$4)':'';
    const {rows}=await c.query('SELECT r.record_id FROM '+promiseTable+' r WHERE r.job_id=$1 AND r.revision=1 AND ($2::uuid IS NULL OR r.record_id>$2)'+clause+' ORDER BY r.record_id LIMIT $3',
      due?[job.id,cursor,batch,asOfDate]:[job.id,cursor,batch]);
    for(const r of rows){const {events}=await promiseHistory(c,job,r.record_id),entry=promiseAsOf(events,asOfDate,basis);if(status==='all'||entry.report.status===status)items.push(entry);}
    if(rows.length<batch)break;cursor=rows[rows.length-1]!.record_id;
  }
  const page=items.slice(0,limit);return {items:page,nextAfterId:items.length>limit?page.at(-1)!.report.promiseId:null,asOfDate,basis,status};
}
