import {proposalHash} from '../proposals/presentation.js';
import {bad,conflict,corrupt,edition,pin,type Env,type V} from './model.js';
import {buildPlan} from './projector.js';

export function historicalEvent(env:Env,raw:V,actions:string[]){
  const source=pin(raw),event=env.history[source.revision-1];
  if(!event||event.planId!==source.id||event.sha256!==source.sha256||!actions.includes(event.action))
    return conflict('Choose the exact saved edition from this cash plan.');
  return event;
}

export function forecastFacts(plan:V){
  if(plan.status==='pending'||plan.currency!=='USD'||plan.weeks.length!==13)return bad('Approve a complete 13-week USD forecast first.');
  for(const [index,w] of plan.weeks.entries()){
    if(BigInt(w.openingCents)+BigInt(w.inflowCents)-BigInt(w.outflowCents)!==BigInt(w.endingCents)
      ||(index>0&&w.openingCents!==plan.weeks[index-1].endingCents))return corrupt();
  }
  return {title:plan.title,currency:plan.currency,startOn:plan.startOn,openingCents:plan.openingCents,weeks:plan.weeks,
    openingEvidence:plan.openingEvidence??null,accountReference:plan.accountReference??null,
    parent:plan.parent??null,scenario:plan.scenario??false,lines:plan.lines??[],overdueLines:plan.overdueLines??[],
    liquidity:plan.liquidity??null,confidenceBridge:plan.confidenceBridge??null};
}

export function savedSnapshot(env:Env,input:V){
  const approval=historicalEvent(env,input,['approve_forecast_snapshot']);
  const prepared=historicalEvent(env,approval.data.snapshot,['prepare_forecast_snapshot']);
  const basis=historicalEvent(env,prepared.result.source,env.history.map(e=>e.action));
  const facts=forecastFacts(buildPlan(env.history.slice(0,basis.revision)));
  const fingerprint=proposalHash(facts);
  if(fingerprint!==prepared.result.projectionSha256||fingerprint!==proposalHash(prepared.result.facts)
    ||fingerprint!==approval.result.projectionSha256||prepared.actor===approval.actor)return corrupt();
  return {approval,prepared,basis:edition(basis),facts,projectionSha256:fingerprint};
}
