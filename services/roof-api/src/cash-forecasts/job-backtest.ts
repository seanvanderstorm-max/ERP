import {receiptVariance} from './receipt-variance.js';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {requireGrant} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {financeMember} from '../finance/service.js';
import {authorizeJob} from '../documents/service.js';
import {scopedInvoicePayerSplit} from '../cash/payer-split.js';
import {history} from './service.js';
import {savedSnapshot} from './forecast-baseline.js';
import {calendarDay} from '../supplements/package-submissions.js';
import {conflict,edition,exact,id,type V} from './model.js';
export async function jobBacktest(pool:Pool,ctx:RequestContext,planId:string,jobId:string,q:V){
 exact(q,['revision','sha256']);const revision=Number(q.revision);
 if(!Number.isSafeInteger(revision)||revision<1)return conflict('Choose an approved forecast edition.');
 return withScope(pool,ctx,async c=>{
   const now=await financeMember(c,ctx,'finance:read',false);await authorizeJob(c,now,id(jobId),'jobs:read');
   for(const grant of ['billing:read','cash:read'])requireGrant(now,grant);
   const env=await history({c,ctx:now,history:[],plan:null},id(planId),revision),baseline=savedSnapshot(env,{id:planId,revision,sha256:q.sha256});
   const planned:V[]=baseline.facts.lines.filter((l:V)=>l.sourceKind==='invoice'&&l.source.jobId===jobId&&l.confidence!=='scenario').map((l:V)=>({id:l.id,invoiceId:l.source.id,invoiceVersionId:l.source.versionId,payer:l.payer??null,date:l.date,amountCents:l.amountCents}));
   const invoices=(await c.query("SELECT id FROM roof_ops.billing_record WHERE kind='invoice' AND effective_revision IS NOT NULL AND packet#>>'{job,id}'=$1 ORDER BY id",[jobId])).rows;
   const actual:V[]=[];for(const invoice of invoices){const s=await scopedInvoicePayerSplit(c,now,invoice.id);
     for(const a of s.allocations)if(a.fundingKind==='receipt')actual.push({invoiceId:invoice.id,invoiceVersionId:a.invoiceVersionId,applicationId:a.applicationId,versionId:a.applicationVersionId,payer:a.payer?.role??null,date:a.receiptDate,amountCents:a.amountCents});}
   const approvedOn=calendarDay(baseline.approval.createdAt,'America/Chicago');
   const weeks=baseline.facts.weeks.map((w:V)=>{
     const isIn=(x:V)=>x.date>=w.startOn&&x.date<=w.endOn,plannedIn=(x:V)=>isIn(x)||(w.week===1&&x.date<w.startOn);
     const sum=(xs:V[])=>xs.reduce((n,x)=>n+BigInt(x.amountCents),0n);
     const expected=sum(planned.filter(plannedIn)),observed=sum(actual.filter(isIn));
     const effects=receiptVariance(w,baseline.facts.startOn,planned,actual);
     if(BigInt(effects.timingCents)+BigInt(effects.amountCents)!==observed-expected)throw Error('Weekly receipt variance does not reconcile.');
     return {effects,week:w.week,start:w.startOn,end:w.endOn,forecastCents:String(expected),receiptCents:String(observed),differenceCents:String(observed-expected),timing:approvedOn<w.startOn?'prospective':'retrospective'};
   });return {jobId,approved:edition(baseline.approval),approvedOn,projectionSha256:baseline.projectionSha256,weeks,financialEffect:'none'};
 });
}