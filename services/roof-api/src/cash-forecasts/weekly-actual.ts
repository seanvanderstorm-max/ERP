import {authorizeJob} from '../documents/service.js';
import {verifyPrivateEvidence} from '../claims/amendment-base.js';
import {bankReviewMember,privateVisibility as authorizeBankEvidence} from '../bank-reviews/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {mapRow} from '../records/repository.js';
import {bankReviewRetained} from '../bank-reviews/packet.js';
import {documentPin} from './p9a.js';
import {historicalEvent} from './forecast-baseline.js';
import {bad,cents,conflict,corrupt,edition,exact,id,plus,type Env,type V} from './model.js';

export const completedCashWeek=(sunday:string,texasToday:string)=>sunday<texasToday;

export function reconcileAmounts(input:V){
  const openingCents=cents(input.openingCents,true),closingCents=cents(input.closingCents,true);
  const inflowCents=cents(input.inflowCents),outflowCents=cents(input.outflowCents);
  if(BigInt(openingCents)+BigInt(inflowCents)-BigInt(outflowCents)!==BigInt(closingCents))
    return bad('Opening cash plus receipts less payments must equal the observed closing cash.');
  return {openingCents,inflowCents,outflowCents,closingCents};
}

export async function bankEvidence(env:Env,raw:V,current:boolean){
  exact(raw,['id','versionId','sha256']);
  const now=await bankReviewMember(env.c,env.ctx,'bank-reviews:read',false);
  const source={id:id(raw.id),versionId:id(raw.versionId),sha256:raw.sha256};
  const version=(await env.c.query('SELECT * FROM roof_ops.bank_review_version WHERE record_id=$1 AND id=$2',[source.id,source.versionId])).rows[0];
  if(!version||version.action!=='accept'||version.snapshot.state!=='accepted'||version.snapshot.effectiveRevision!==version.number
       ||version.snapshot_sha256!==source.sha256||proposalHash(version.snapshot)!==source.sha256)
    return conflict('Choose an independently accepted bank review edition for this entity.');
  await authorizeBankEvidence(env.c,now,version.snapshot);
  if(current){
    const row=(await env.c.query('SELECT * FROM roof_ops.bank_review_record WHERE id=$1',[source.id])).rows[0];
    if(!row)return conflict('Bank review unavailable.');
    const journal=await bankReviewRetained(env.c,mapRow(row));
    if(journal.root.state!=='accepted'||journal.effective?.versionId!==source.versionId)return conflict('Bank review changed before the observation was accepted.');
  }
  const packet=version.snapshot.packet,bank=packet.source.snapshot.packet.import.snapshot.packet;
  if(packet.currency!=='USD'||packet.entityId!==env.ctx.entityId||packet.startsOn!==bank.startsOn||packet.endsOn!==bank.endsOn)return corrupt();
  let inflow=0n,outflow=0n;
  for(const line of bank.lines){
    const amount=BigInt(line.amountCents);
    if(amount>=0n)inflow+=amount;else outflow-=amount;
  }
  const amounts=reconcileAmounts({openingCents:bank.openingCents,closingCents:bank.closingCents,inflowCents:String(inflow),outflowCents:String(outflow)});
  return {source,amounts,startsOn:packet.startsOn,endsOn:packet.endsOn,accountCode:packet.bankAccountCode,accountLabel:packet.accountLabel};
}

export async function actualEvidence(env:Env,event:V,current:boolean){
  const d=event.data;
  if(d.sourceKind==='accepted_bank_review'){
    const checked=await bankEvidence(env,d.bankReview,current);
    if(proposalHash(checked.amounts)!==proposalHash(event.result.amounts)||checked.startsOn!==d.weekStart||checked.endsOn!==plus(d.weekStart,6))
      return corrupt();
  }else if(d.sourceKind==='private_statement'){
    if(current)await documentPin(env,d.statement);
    else{
      await authorizeJob(env.c,env.ctx,d.statement.jobId,'documents:read');
      await verifyPrivateEvidence(env.c,d.statement.jobId,{...d.statement,kind:'job_document'},false);
    }
  }else return corrupt();
}

export function approvedActual(env:Env,raw:V){
  const approval=historicalEvent(env,raw,['approve_weekly_actual']);
  const observed=historicalEvent(env,approval.data.observation,['record_weekly_actual']);
  if(approval.actor===observed.actor||proposalHash(approval.result.amounts)!==proposalHash(observed.result.amounts))return corrupt();
  return {approval,observed,amounts:reconcileAmounts(observed.result.amounts),source:observed.data.statement??observed.data.bankReview};
}
export const latestActual=(env:Env,start:string)=>env.history.filter(x=>x.action==='approve_weekly_actual'&&x.result.weekStart===start).at(-1);
export function superseding(env:Env,start:string,input:V|null|undefined){
  const existing=latestActual(env,start);
  if(existing){
    if(!input||historicalEvent(env,input,['approve_weekly_actual']).sha256!==existing.sha256)
      return conflict('To correct this week, select its latest approved observation.');
    return edition(existing);
  }
  if(input)return conflict('This week has no previously accepted observation.');
  return null;
}
