import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {financeMember} from '../finance/service.js';
import {scopedInvoicePayerSplit} from '../cash/payer-split.js';
import {history} from './service.js';
import {id,conflict,type Env,type V} from './model.js';
export function settleReceipts(lines:V[],applications:V[],baseline:V[]){
 const rows=lines.map(l=>({id:l.id,date:l.date,payer:l.payer??null,forecastCents:l.amountCents,remainingCents:l.amountCents,matchedCents:'0'})).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
 let unresolved=0n;const matches:V[]=[];
 for(const app of applications){
   const prev=baseline.find(a=>a.id===app.applicationId),delta=BigInt(app.amountCents)-BigInt(prev?.amountCents??'0');
   if(!delta)continue;
   if(delta<0n||app.fundingKind!=='receipt'||!app.isCurrentInvoiceVersion||!app.isCurrentFundingVersion){unresolved+=delta;continue;}
   let left=delta;const role=app.payer?.role??null;
   for(const r of [...rows.filter(r=>r.payer!==null&&r.payer===role),...rows.filter(r=>r.payer===null)]){
     const open=BigInt(r.remainingCents),use=open<left?open:left;if(!use)continue;
     r.remainingCents=String(open-use);r.matchedCents=String(BigInt(r.matchedCents)+use);left-=use;
     matches.push({lineId:r.id,applicationId:app.applicationId,applicationVersionId:app.applicationVersionId,date:app.receiptDate,cents:String(use),reference:app.receiptReference});
   }unresolved+=left;
 }
 for(const prev of baseline)if(!applications.some(a=>a.applicationId===prev.id))unresolved-=BigInt(prev.amountCents);
 return {rows,matches,unresolvedCents:String(unresolved)};
}
export async function receiptReview(pool:Pool,ctx:RequestContext,planId:string,lineId:string){
 return withScope(pool,ctx,async c=>{
   const now=await financeMember(c,ctx,'finance:read',false),env=await history({c,ctx:now,history:[],plan:null},id(planId));
   const line=env.plan!.lines.find((l:V)=>l.id===id(lineId)&&l.sourceKind==='invoice');if(!line)return conflict('The forecast receipt line is unavailable.');
   const split=await scopedInvoicePayerSplit(c,now,line.source.id),lines=env.plan!.lines.filter((l:V)=>l.sourceKind==='invoice'&&l.source.id===line.source.id&&l.source.versionId===line.source.versionId);
   let parent:Env=env,evidence;
   while(true){evidence=parent.history.map(e=>e.result.sourceEvidence).find(s=>s?.pin?.basisSha256===line.source.basisSha256);if(evidence||!parent.history[0]?.result.parent)break;
     const p=parent.history[0]!.result.parent;parent=await history({...env,history:[],plan:null},p.id,p.revision);}
   const settlement=evidence&&split.invoice.versionId===line.source.versionId?settleReceipts(lines,split.allocations,evidence.applications??[]):null;
   return {...split,settlement};
 });
}