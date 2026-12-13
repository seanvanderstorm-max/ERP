import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import type {V} from '../claims/amendment-base.js';
import {proposalHash} from '../proposals/presentation.js';
import {billingHistory,billingPin,billingVisible,type BillingReceipt} from './billing-reconciliation.js';
import {factVisibility,workpaperCorrupt} from './contract-facts.js';
import {acceptanceContext,acceptanceHistory,acceptancePin,acceptanceStates,datedAcceptanceRecords,acceptanceVisible,allocationPrice,obligationState,type AcceptanceReceipt} from './customer-acceptance-journal.js';
import {currentBillingEdition} from './customer-retainage-treatment.js';
import {forecastPin} from './forecast-basis.js';
import {currentWorkpaperPair,priceEditionPin} from './margin-movement.js';
import {measurePin,measurementHistory,measurementVisible,type MeasurementReceipt} from './measurement-journal.js';
import {bridgePin,bridgeVisibility} from './price-bridge.js';

type Basis=Awaited<ReturnType<typeof acceptanceContext>>;
type Assignment=Basis['assignments'][number];
type Price=Basis['prices'][number];
export type PositionProof={candidate:V;billing:BillingReceipt;assignment:Assignment;price:Price;measure:MeasurementReceipt|null;acceptances:AcceptanceReceipt[]};
export function positionProofVisible(now:RequestContext,r:PositionProof){
  return billingVisible(now,r.billing)&&factVisibility(now,r.assignment.source)&&bridgeVisibility(now,r.price).visible&&
    (!r.measure||measurementVisible(now,r.measure))&&r.acceptances.every(a=>acceptanceVisible(now,a));
}
function position(earned:string,bill:V){
  const net=BigInt(earned)-BigInt(bill.grossBilledCents);
  return {earnedCents:earned,grossBilledCents:bill.grossBilledCents,retainedIncludedCents:bill.retainedIncludedCents,positionCents:String(net),
    overbilledCents:String(net<0n?-net:0n),underbilledCents:String(net>0n?net:0n)};
}
function calculate(cutoff:string,bill:BillingReceipt,a:Assignment,price:Price,measure:MeasurementReceipt|null,acceptances:AcceptanceReceipt[],through:number|null):PositionProof{
  const method=a.event.policy.method,earnedCents=measure?measure.event.data.earnedCents:String(acceptances.reduce((sum,r)=>sum+BigInt(r.event.allocatedCents),0n));
  const earned={earnedCents,measurement:measure?measurePin(measure.event):null,assignment:bridgePin(a.event),price:priceEditionPin(price.event),forecast:measure?forecastPin(measure.pair.forecast.event):null,
    acceptances:acceptances.map(r=>({...acceptancePin(r.event),code:r.event.obligation.code,allocatedCents:r.event.allocatedCents})),acceptanceThroughRevision:through};
  const raw={cutoff,currency:'USD',method,earned,billing:billingPin(bill.event),amounts:position(earnedCents,bill.event.totals)};
  return {candidate:{...raw,sha256:proposalHash(raw)},billing:bill,assignment:a,price,measure,acceptances};
}
function pointInputs(a:Assignment,price:Price,map:V,cutoff:string,all:AcceptanceReceipt[]){
  const original=allocationPrice(price.event),states=acceptanceStates(datedAcceptanceRecords(all,cutoff)),records:AcceptanceReceipt[]=[];
  for(const obligation of map.data.obligations){
    const active=obligationState(states,map,obligation.code).active;
    if(active&&active.event.acceptedDate<=cutoff)records.push(active);
  }
  const complete=map.sha256===a.event.obligations.sha256&&records.every(r=>r.event.allocatedCents!==null&&r.event.price?.authoritySha256===original.authoritySha256);
  return {records,complete};
}
export async function currentPositionCandidate(c:PoolClient,now:RequestContext,job:V,cutoff:string):Promise<{state:string;proof:PositionProof|null}>{
  const b=await currentBillingEdition(c,now,job,cutoff);
  if(!b.current||!b.record)return {state:'missing_billing',proof:null};
  const context=await acceptanceContext(c,job,cutoff),a=context.assignments.at(-1),price=context.prices.at(-1);
  if(!a||!price)return {state:'missing_earned',proof:null};
  if(!factVisibility(now,a.source)||!bridgeVisibility(now,price).visible)return {state:'restricted',proof:null};
  if(a.event.sha256!==price.event.data.assignment.sha256)return {state:'incompatible_basis',proof:null};
  if(a.event.policy.method==='cost_to_cost'){
    const history=await measurementHistory(c,job),m=history.filter(r=>r.event.cutoff===cutoff&&r.event.decision==='accept').at(-1);
    if(!m)return {state:'missing_earned',proof:null};if(!measurementVisible(now,m))return {state:'restricted',proof:null};
    const current=await currentWorkpaperPair(c,job,cutoff);
    if(!current||m.pair.price.event.sha256!==price.event.sha256||m.pair.forecast.event.sha256!==current.forecast.event.sha256)return {state:'incompatible_basis',proof:null};
    return {state:'available',proof:calculate(cutoff,b.record,a,price,m,[],null)};
  }
  const h=await acceptanceHistory(c,job),map=context.maps[a.event.obligations.revision-1]?.event??workpaperCorrupt(),v=pointInputs(a,price,map,cutoff,h);
  if(v.records.some(r=>!acceptanceVisible(now,r)))return {state:'restricted',proof:null};
  if(!v.complete)return {state:'unpriced_acceptance',proof:null};
  return {state:'available',proof:calculate(cutoff,b.record,a,price,null,v.records,h.filter(r=>r.event.cutoff<=cutoff).at(-1)?.event.revision??0)};
}
export async function historicalPositionProof(c:PoolClient,job:V,cutoff:string,old:V):Promise<PositionProof>{
  const context=await acceptanceContext(c,job,cutoff),a=context.assignments[old.earned.assignment.revision-1],price=context.prices[old.earned.price.revision-1],
    bill=(await billingHistory(c,job,cutoff,old.billing.revision)).at(-1);
  if(!a||!price||!bill||a.event.sha256!==price.event.data.assignment.sha256||old.method!==a.event.policy.method)return workpaperCorrupt();
  let r:PositionProof;
  if(old.method==='cost_to_cost'){
    const m=(await measurementHistory(c,job,old.earned.measurement.revision)).at(-1);
    if(!m||m.event.decision!=='accept'||m.event.cutoff!==cutoff||m.pair.price.event.sha256!==price.event.sha256)return workpaperCorrupt();
    r=calculate(cutoff,bill,a,price,m,[],null);
  }else{
    const through=old.earned.acceptanceThroughRevision;if(!Number.isSafeInteger(through)||through<0)return workpaperCorrupt();
    const h=await acceptanceHistory(c,job,through),map=context.maps[a.event.obligations.revision-1]?.event??workpaperCorrupt(),v=pointInputs(a,price,map,cutoff,h);
    if((h.at(-1)?.event.revision??0)!==through||!v.complete)return workpaperCorrupt();
    r=calculate(cutoff,bill,a,price,null,v.records,through);
  }
  if(proposalHash(r.candidate)!==proposalHash(old))return workpaperCorrupt();
  return r;
}
