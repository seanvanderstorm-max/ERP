import {proposalHash} from '../proposals/presentation.js';
import {sealedEvidence} from '../group-reporting/group-seal.js';
import {historical} from '../group-reporting/model.js';
import {loadGroup} from '../group-reporting/service.js';
import {conflict,corrupt,note,pin,rule,type Env,type V} from './model.js';

type Side='prior'|'current';
async function readPeriod(env:Env,value:V,period:string){
  const seal=pin(value),group=await loadGroup(env.c,env.ctx,seal.id,seal.revision);
  const event=historical(group,seal,'seal_group_close');
  const evidence=await sealedEvidence(group,event.data.approval);
  if(evidence.evidenceSha256!==event.result.evidenceSha256||evidence.packet.packetSha256!==event.result.packetSha256)return corrupt();
  const {trial,income,balance,traces}=evidence,[year,m]=period.split('-').map(Number) as [number,number];
  const end=new Date(Date.UTC(year,m,0)).toISOString().slice(0,10);
  if(trial.reportingEntityId!==env.ctx.entityId||trial.currency!=='USD'||group.book.calendar?.basis!=='accrual'||
    trial.periodStart!==period+'-01'||trial.periodEnd!==end||trial.sourceEditions.length!==1||trial.sourceEditions[0].fromEntityId!==env.ctx.entityId)
    return conflict('Choose the stand-alone USD accrual close sealed for this company and the exact calendar month.');
  const rows:V[]=trial.rows.map((r:V)=>({code:r.code,label:r.label,classification:r.classification,
    amountCents:String(BigInt(r.netDebitCents)*(['income','liability','equity'].includes(r.classification)?-1n:1n)),
    traceSha256:traces.find((t:V)=>t.code===r.code)!.traceSha256}));
  return {month:period,seal,evidenceSha256:evidence.evidenceSha256,trialSha256:trial.reportSha256,rows,
    netIncomeCents:income.netIncomeCents,assetsCents:balance.assetsCents,liabilitiesCents:balance.liabilitiesCents,
    equityCents:balance.equityCents,equityBeforeEarningsCents:balance.equityBeforeEarningsCents,
    documentedZero:trial.sourceEditions[0].evidenceKind==='new_company_zero',traceEndpoint:'/v1/group-reporting/'+seal.id};
}
export function attachClose(phase:string,side:Side){
  const key=side+'Close';
  return rule(phase,async(env,d)=>{
    if(env.book[key])return conflict('A close is already attached to this edition. Start a new comparison for revised closes.');
    if(side==='current'&&!env.book.priorClose)return conflict('Attach the prior monthly close first.');
    const seal=pin(d.seal),snapshot=await readPeriod(env,seal,env.book.periods[side]);
    return {data:{seal,reason:note(d.reason)},result:{set:{[key]:snapshot}}};
  },async(env,event)=>{
    const snapshot=await readPeriod(env,event.data.seal,env.book.periods[side]);
    if(proposalHash(snapshot)!==proposalHash(event.result.set[key]))return corrupt();
  });
}
