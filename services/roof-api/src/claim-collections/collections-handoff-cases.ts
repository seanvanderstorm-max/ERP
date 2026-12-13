import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import type {V} from '../claims/amendment-base.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {collectionCaseAccess} from './case-access.js';
import {disputeTable,journalPin,promiseTable} from './collection-job-journal.js';
import {disputeHistory,disputeTransition} from './collection-payer-disputes.js';
import {promiseHistory} from './collection-promises.js';
import {depreciationHistory,depreciationTable,fileCorrupt} from './depreciation-file.js';
import {receiptMatchView} from './depreciation-receipt-matches.js';
import {carrierDecisionView} from './depreciation-decisions.js';
import {disputeResolutionView} from './dispute-resolutions.js';
import {heldCheckAt,heldReleasePage} from './held-checks.js';
import {heldReturnHistory} from './held-check-returns.js';
import {mortgageHistory,withBankReturn} from './mortgage-case.js';
import {checklistZone} from './mortgage-checklist.js';
import {releaseBalance,releasePin} from './mortgage-draw-matches.js';
import {instrumentView} from './mortgage-instruments.js';
import {promiseAsOf} from './promise-as-of.js';

export type HandoffSections={billing:boolean;cash:boolean;claims:boolean;documents:boolean};
const known=(e:V,day:string)=>calendarDay(e.createdAt,checklistZone)<=day;
function proof(events:V[],s:HandoffSections){
  return events.filter(e=>s.cash||!['match_decision_receipt','void_decision_match','match_promise_receipt','void_promise_match'].includes(e.action)).map(e=>{
    const d=e.data??e,source=d.evidence??d.terms?.evidence;
    const evidence=source?.kind==='external_reference'?{kind:source.kind,reference:source.reference,sha256:source.sha256}:
      source?.kind==='job_document'&&s.documents?{kind:source.kind,documentId:source.documentId,versionId:source.versionId,sha256:source.sha256}:null;
    return {event:journalPin(e),action:e.action,actor:e.actor,recordedAt:e.createdAt,
      sourceReference:d.sourceReference??d.carrierReference??d.terms?.sourceReference??d.release?.sourceReference??d.checkSourceReference??evidence?.reference??null,evidence};
  });
}
async function jobCases(c:PoolClient,job:V,day:string,s:HandoffSections){
  const cases:V[]=[];
  for(const table of [disputeTable,promiseTable]){
    const ids=(await c.query('SELECT record_id FROM '+table+' WHERE job_id=$1 AND revision=1 ORDER BY record_id',[job.id])).rows;
    for(const {record_id:recordId} of ids){
      const common={recordId,claimId:null};
      if(table===disputeTable){
        const {events}=await disputeHistory(c,job,recordId),visible=events.filter(e=>known(e,day));if(!visible.length)continue;
        const d=visible.reduce<V|null>((prior,e)=>disputeTransition(e,prior),null)!;if(d.status!=='open')continue;
        cases.push({...common,kind:'dispute',title:d.invoice.invoiceReference+' · '+d.payer.payerName,status:d.status,amountCents:disputeResolutionView(d).remainingCents,
          source:journalPin(visible.at(-1)!),apiPath:'/v1/jobs/'+job.id+'/collection-disputes/'+recordId,evidence:proof(visible,s)});
      }else{
        const {events}=await promiseHistory(c,job,recordId),visible=events.filter(e=>known(e,day));if(!visible.length)continue;
        const {report}=promiseAsOf(visible,day,'recorded_by_day');if(!['open','due_today','overdue'].includes(report.status))continue;
        cases.push({...common,kind:'promise',title:report.terms!.promisedBy,status:report.status,amountCents:report.remainingCents,
          source:report.terms!.event,apiPath:'/v1/jobs/'+job.id+'/collection-promises/'+recordId,evidence:proof(visible,s)});
      }
    }
  }
  return cases;
}
async function checkCase(c:PoolClient,claim:string,checkId:string,day:string,s:HandoffSections){
  const base='/v1/claims/'+claim+'/held-checks/'+checkId;
  const open=await heldCheckAt(c,claim,checkId,1);if(!known(open,day)||open.checkDate>day)return null;
  const releases:V[]=[];let cursor:number|null=null;
  for(;;){
    const batch:V[]=await heldReleasePage(c,claim,checkId,cursor,100);
    for(const e of batch)if(known(e,day)&&e.release.releaseDate<=day)releases.push(e);
    if(batch.length<100)break;cursor=batch.at(-1)!.revision;
  }
  releases.reverse();
  const released=releases.reduce((n,e)=>n+BigInt(e.release.amountCents),0n),gross=BigInt(open.faceCents)-released;
  if(gross<0n)return fileCorrupt();
  const last=releases.at(-1)??open,check={...last,remainingCents:String(gross),releasedCents:String(released)};
  const {record,events}=await mortgageHistory(c,claim,checkId,day);
  const returns=(await heldReturnHistory(c,claim,checkId)).events.filter(e=>known(e,day));
  const lastReturn=returns.at(-1),active=lastReturn?.action==='record_return'&&lastReturn.data.returnDate<=day?{...lastReturn.data,event:journalPin(lastReturn)}:null;
  const instrument=withBankReturn(instrumentView(record,check),active),unmatched=releases.some(e=>releaseBalance(record?.drawMatches?.items??[],releasePin(e)).remainingCents!=='0');
  const pending=record?.documentChecklist?.items.some((i:V)=>i.status!=='completed')||record?.inspections?.items.some((i:V)=>i.status==='scheduled')||record?.endorsements?.outstandingCount>0;
  const status=active?'returned':instrument.disputedCents!=='0'?instrument.status:instrument.availableCents!=='0'?'held':unmatched?'unmatched_release':pending?'followup_open':'closed';
  const evidence=proof([open,...releases,...events,...returns],s).sort((a,b)=>a.recordedAt.localeCompare(b.recordedAt)||a.event.id.localeCompare(b.event.id));
  const entry=status==='closed'?null:{kind:'held_check',recordId:checkId,claimId:claim,title:open.checkReference,status,amountCents:String(gross),
    source:journalPin(last),apiPath:base,mortgageCasePath:record?base+'/mortgage-case':null,evidence};
  const amounts={grossHeldCents:gross,releasedCents:released,availableCents:BigInt(instrument.availableCents),disputedCents:BigInt(instrument.disputedCents),
    supersededCents:BigInt(instrument.supersededCents),returnedHeldCents:BigInt(instrument.returnedHeldCents??'0')};
  const fundSource={checkId,claimId:claim,checkReference:open.checkReference,checkDate:open.checkDate,faceCents:open.faceCents,registration:journalPin(open),source:journalPin(last),
    sourceReference:open.checkSourceReference,apiPath:base,stop:instrument.stop?.event??null,returned:active?.event??null,
    replacement:instrument.replacement?{checkId:instrument.replacement.instrument.checkId,event:instrument.replacement.event,source:journalPin(instrument.replacement.instrument)}:null,
    releases:releases.map(releasePin),...Object.fromEntries(Object.entries(amounts).map(([k,n])=>[k,String(n)]))};
  return {entry,fundSource,...amounts};
}
export async function handoffCases(c:PoolClient,now:RequestContext,job:V,day:string,s:HandoffSections){
  const cases=s.billing?await jobCases(c,job,day,s):[],fundSources:V[]=[];
  const sums={grossHeldCents:0n,releasedCents:0n,availableCents:0n,disputedCents:0n,supersededCents:0n,returnedHeldCents:0n};
  if(s.claims){
    const claims=(await c.query('SELECT claim_id FROM roof_ops.claim_held_check_event WHERE job_id=$1 AND revision=1 UNION SELECT claim_id FROM '+depreciationTable+' WHERE job_id=$1 AND revision=1 ORDER BY claim_id',[job.id])).rows;
    for(const r of claims){
      const claim=r.claim_id;if((await collectionCaseAccess(c,now,claim)).job.id!==job.id)return fileCorrupt();
      const checks=(await c.query('SELECT check_id FROM roof_ops.claim_held_check_event WHERE claim_id=$1 AND revision=1 ORDER BY check_id',[claim])).rows;
      for(const {check_id:check} of checks){
        const result=await checkCase(c,claim,check,day,s);if(!result)continue;
        for(const k of Object.keys(sums) as (keyof typeof sums)[])sums[k]+=result[k];
        fundSources.push(result.fundSource);
        if(result.entry)cases.push(result.entry);
      }
      const {file,events}=await depreciationHistory(c,claim,day);if(!file)continue;
      const filings=carrierDecisionView(file).byFiling,unanswered=filings.some(f=>f.outstandingCents!=='0'),approved=receiptMatchView(file).byDecision;
      const outstanding=file.deficiencies?.items.some((i:V)=>i.status==='open')||file.completionChecklist?.outstandingCount>0;
      if(!outstanding&&filings.length>0&&!unanswered&&!(s.cash?approved.some(a=>a.remainingCents!=='0'):approved.length>0))continue;
      const visible=proof(events,s),last=visible.at(-1)!;
      cases.push({kind:'depreciation',recordId:file.fileId,claimId:claim,title:file.statement.sourceReference,
        status:outstanding?'evidence_requested':!filings.length?'preparing_request':unanswered?'awaiting_decision':s.cash?'awaiting_receipt_match':'carrier_approval',
        amountCents:null,source:last.event,apiPath:'/v1/claims/'+claim+'/depreciation-file',evidence:visible});
    }
  }
  if(sums.grossHeldCents!==sums.availableCents+sums.disputedCents+sums.supersededCents+sums.returnedHeldCents)return fileCorrupt();
  cases.sort((a,b)=>a.kind.localeCompare(b.kind)||a.recordId.localeCompare(b.recordId));
  const observedFunds=s.claims?Object.fromEntries(Object.entries({...sums,netObservedHeldCents:sums.grossHeldCents-sums.supersededCents}).map(([k,n])=>[k,String(n)])):null;
  return {cases,observedFunds,observedFundSources:s.claims?fundSources:null};
}
