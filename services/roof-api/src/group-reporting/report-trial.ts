import {proposalHash} from '../proposals/presentation.js';
import {reportBasis} from './report-basis.js';
import {conflict,corrupt,edition,historical,project,type Env,type V} from './model.js';

function totals(rows:V[],key:string){
  return String(rows.reduce((amount,row)=>amount+BigInt(row[key]),0n));
}

export async function adjustedTrial(env:Env){
  const basis=await reportBasis(env);
  if(!basis.ready){
    const reasons=(basis.issues as V[]).slice(0,3).map(issue=>issue.detail).filter((detail):detail is string=>typeof detail==='string');
    return conflict('Resolve the outstanding group reporting items. '+reasons.join(' '));
  }
  const rows:V[]=basis.accounts.map((account:V)=>{
    const debit=BigInt(account.sourceDebitCents)+BigInt(account.eliminationDebitCents)+BigInt(account.adjustmentDebitCents);
    const credit=BigInt(account.sourceCreditCents)+BigInt(account.eliminationCreditCents)+BigInt(account.adjustmentCreditCents);
    const net=debit-credit;
    return {...account,activityDebitCents:String(debit),activityCreditCents:String(credit),netDebitCents:String(net),
      debitCents:String(net>0n?net:0n),creditCents:String(net<0n?-net:0n)};
  });
  const columns=['source','elimination','adjustment','activity'];
  const controls:V={};
  for(const name of columns){
    const debitCents=totals(rows,name+'DebitCents'),creditCents=totals(rows,name+'CreditCents');
    if(debitCents!==creditCents)return corrupt();
    controls[name]={debitCents,creditCents};
  }
  const debitCents=totals(rows,'debitCents'),creditCents=totals(rows,'creditCents');
  if(debitCents!==creditCents)return corrupt();
  const report={title:env.book.title,groupId:env.workbookId,reportingEntityId:env.ctx.entityId,periodStart:env.book.periodStart,periodEnd:env.book.periodEnd,currency:'USD',basisSha256:basis.basisSha256,
    rows,controls,debitCents,creditCents,sourceEditions:basis.sourceEditions,issues:basis.issues};
  return {...report,reportSha256:proposalHash(report)};
}
export function frozenTrial(env:Env,raw:V){
  const event=historical(env,raw,'build_adjusted_group_trial');
  const report=event.result.report;
  const {reportSha256,...data}=report;
  if(reportSha256!==proposalHash(data))return corrupt();
  return {event,report};
}
export async function currentTrial(env:Env,raw:V){
  const frozen=frozenTrial(env,raw);
  if((await adjustedTrial(env)).reportSha256!==frozen.report.reportSha256)
    return conflict('The reporting basis changed. Rebuild the trial balance before continuing.');
  return frozen;
}
export function trialAnchor(env:Env){
  return {through:edition(env.history.at(-1)!),incoming:env.incoming.map(e=>({id:e.id,sha256:e.sha256}))};
}
export function archivedEnv(env:Env,anchor:V){
  const e=env.history[anchor.through.revision-1];
  if(!e||e.workbookId!==anchor.through.id||e.sha256!==anchor.through.sha256)return corrupt();
  const original=env.history.slice(0,e.revision);
  const received=new Map(env.incoming.map(x=>[x.id,x]));
  const incoming=(anchor.incoming as V[]).map(p=>{
    const x=received.get(p.id);
    if(!x||x.sha256!==p.sha256)return corrupt();
    return x;
  });
  if(new Set(incoming.map(x=>x.id)).size!==incoming.length)return corrupt();
  return {...env,history:original,book:project(original),incoming};
}
