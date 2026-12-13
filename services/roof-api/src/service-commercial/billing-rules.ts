import type {CommercialSource as Entry} from './forms.js';
import type {Values} from '../service-tickets/forms.js';
import {isActiveCost,pricedAmount,reversed,source} from './cost-math.js';

export const costKinds=['labor_cost','part_cost','travel_cost','service_expense','trade_cost'];
export const chargeKinds=['labor_charge','part_charge','travel_charge','recovery_charge','fixed_charge'];
export const absorbedKinds=['included_cost','warranty_cost','goodwill_cost'];
export const lineKinds=[...chargeKinds,...absorbedKinds,'fixed_cost_allocation'];
export function authorityRoot(terms:Entry){return terms.kind==='billing_amend'?String(terms.values.authority):terms.id;}
export function currentTerms(history:Entry[],root:string){
  return history.findLast(e=>e.kind==='billing_amend'&&e.values.authority===root)||source(history,root);
}
export function liveConsent(history:Entry[],authorization:Entry){
  const last=history.findLast(e=>e.kind==='authorization'&&e.values.scope===authorization.values.scope);
  return authorization.values.decision==='Authorized'&&last?.id===authorization.id;
}
export function currentAcceptance(history:Entry[],terms:Entry,ack:Entry){
  return ack.values.outcome==='Accepted'&&source(history,terms.values.authorization).values.scope===ack.values.scope&&
    history.findLast(e=>e.kind==='completion_ack'&&e.values.repair===ack.values.repair&&e.values.scope===ack.values.scope)?.id===ack.id;
}
export function scopeLines(history:Entry[],root:string){
  return history.filter(e=>lineKinds.includes(e.kind)&&!reversed(history,e.id)&&authorityRoot(source(history,e.values.terms))===root);
}
export const sumCents=(entries:Entry[])=>entries.reduce((s,e)=>s+BigInt(e.amountCents??'0'),0n);
export function termsProblem(history:Entry[],terms:Entry){
  if(currentTerms(history,authorityRoot(terms)).id!==terms.id)return 'Choose the current version of these billing terms.';
  if(!liveConsent(history,source(history,terms.values.authorization)))return 'The selected scope authorization is no longer current.';
}
export function activeHolds(history:Entry[]){
  return history.filter(e=>e.kind==='billing_hold'&&!history.some(r=>r.kind==='hold_release'&&r.values.hold===e.id));
}
export function lineProblem(values:Values,history:Entry[],method:string,amount:string){
  const terms=source(history,values.terms),root=authorityRoot(terms);
  const issue=termsProblem(history,terms);if(issue)return issue;
  if(terms.values.method!==method)return 'The current authorized billing method does not permit this treatment.';
  if(values.cost){
    const cost=source(history,values.cost);
    if(!isActiveCost(history,cost))return 'This cost or its field source was corrected.';
    if(history.some(e=>lineKinds.includes(e.kind)&&e.values.cost===cost.id&&!reversed(history,e.id)))return 'This cost already has a billing disposition.';
  }
  if(sumCents(scopeLines(history,root).filter(e=>chargeKinds.includes(e.kind)))+BigInt(amount)>BigInt(terms.values.limitCents!))
    return 'This charge would exceed the approved scope limit.';
}
export function tmProblem(values:Values,history:Entry[]){
  return lineProblem(values,history,'Time and materials',pricedAmount(values,history));
}
