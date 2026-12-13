import {proposalHash} from '../proposals/presentation.js';
import {serviceForms} from '../service-tickets/forms.js';
import {absorbedKinds,activeHolds,authorityRoot,chargeKinds,costKinds,currentAcceptance,currentTerms,lineKinds,sumCents,termsProblem} from './billing-rules.js';
import {isActiveCost,reversed,source} from './cost-math.js';
import {commercialForms,type CommercialSource as Entry} from './forms.js';
import {previouslyHanded,reviewProblem} from './packet-rules.js';
import {integrity} from './records.js';

export const queueFilters=['all','unpriced','unallocated','held','stale','awaiting_review','awaiting_invoice','awaiting_reconciliation','ready_to_handoff','handed_off','reconciled'];
export const evidenceCategories=['all','actual','unpriced','charge','absorbed','unallocated','fixed_fee','invoice','credit','hold','stale','review','handoff','reconciliation','evidence'];
export const physicalKinds=['labor_time','part_use','service_trip'];
export const queueFieldKinds=[...physicalKinds,'completion_ack'];
const valuationKeys:Record<string,string>={labor_cost:'labor',part_cost:'use',travel_cost:'trip'};
const forms=new Map([...serviceForms,...commercialForms].map(f=>[f.kind,f.title]));
type Heads={ticketRevision:number;ticketSha256:string;revision:number;latestSha256:string|null};

export function billingPosition(jobId:string,ticketId:string,history:Entry[],heads:Heads){
  const categories=new Map(history.map(e=>[e.id,new Set<string>()]));
  if(categories.size!==history.length)return integrity();
  const mark=(e:Entry,category:string)=>categories.get(e.id)!.add(category);
  const costs=history.filter(e=>costKinds.includes(e.kind)&&isActiveCost(history,e));
  const lines=history.filter(e=>lineKinds.includes(e.kind)&&!reversed(history,e.id));
  const charges=lines.filter(e=>chargeKinds.includes(e.kind));
  const absorbed=lines.filter(e=>absorbedKinds.includes(e.kind));
  const valued=new Set(costs.map(e=>e.values[valuationKeys[e.kind]!]));
  const allocated=new Set(lines.map(e=>e.values.cost));
  const voidedField=new Set(history.flatMap(e=>e.kind==='labor_void'?[e.values.labor]:e.kind==='part_quantity_void'?[e.values.entry]:[]));
  const unpriced=history.filter(e=>physicalKinds.includes(e.kind)&&!valued.has(e.id)&&!voidedField.has(e.id));
  const unallocated=costs.filter(e=>!allocated.has(e.id));
  const invoices=history.filter(e=>e.kind==='invoice_observed');
  const credits=history.filter(e=>e.kind==='credit_observed');
  const holds=activeHolds(history);
  for(const [category,entries] of Object.entries({actual:costs,charge:charges,absorbed,unpriced,unallocated,invoice:invoices,credit:credits,hold:holds})){
    for(const entry of entries)mark(entry,category);
  }
  // A field correction can invalidate a previously accepted cost or disposition.
  // A historical invoice still contributes its exact documented allocation.
  for(const cost of history.filter(e=>costKinds.includes(e.kind)&&!reversed(history,e.id)&&!isActiveCost(history,e)))mark(cost,'stale');
  for(const line of lines){
    const terms=source(history,line.values.terms),root=authorityRoot(terms);
    if(line.values.cost&&!isActiveCost(history,source(history,line.values.cost)))mark(line,'stale');
    if(line.kind==='fixed_cost_allocation'){
      const fee=source(history,line.values.fee),cost=source(history,line.values.cost);
      mark(line,'fixed_fee');mark(fee,'fixed_fee');mark(cost,'fixed_fee');
      if(reversed(history,fee.id))mark(line,'stale');
    }
    if(line.revision>previouslyHanded(history,root)){
      if(termsProblem(history,currentTerms(history,root)))mark(line,'stale');
      if(line.kind==='fixed_charge'&&!currentAcceptance(history,terms,source(history,line.values.ack)))mark(line,'stale');
    }
  }

  const handoffs=history.filter(e=>e.kind==='controller_handoff');
  const receipts=history.filter(e=>e.kind==='handoff_receipt');
  const latestHandoffs=new Map(handoffs.map(e=>[String(e.values.review),e]));
  const lastReceipts=new Map(receipts.map(e=>[String(e.values.handoff),e]));
  const matches=new Map<string,Entry>();
  for(const invoice of invoices){
    const observations=history.filter(e=>e.values.invoice===invoice.id&&['credit_observed','invoice_reconcile'].includes(e.kind));
    for(const e of observations)if(e.kind==='invoice_reconcile')mark(e,'reconciliation');
    const latest=observations.at(-1);
    const reviewId=String(invoice.values.review),transfer=latestHandoffs.get(reviewId),receipt=transfer&&lastReceipts.get(transfer.id);
    const afterReturn=receipt?.values.outcome==='Returned for correction'?receipt.revision:0;
    if(latest?.kind==='invoice_reconcile'&&latest.values.result==='Matched'&&latest.revision>afterReturn)matches.set(reviewId,latest);
    else {
      const lastComparison=observations.findLast(e=>e.kind==='invoice_reconcile');
      if(lastComparison)mark(lastComparison,'stale');
    }
  }

  const handedReviews=new Set([...latestHandoffs.keys()].filter(id=>lastReceipts.get(latestHandoffs.get(id)!.id)?.values.outcome!=='Returned for correction'));
  for(const handoff of handoffs)mark(handoff,'handoff');
  for(const receipt of receipts){
    mark(receipt,'handoff');
    const transfer=source(history,receipt.values.handoff);
    if(receipt.values.outcome!=='Returned for correction'||latestHandoffs.get(String(transfer.values.review))?.id!==transfer.id)continue;
    const review=source(history,transfer.values.review),packet=source(history,review.values.packet),root=authorityRoot(source(history,packet.values.terms));
    if(transfer.values.reconciliation||previouslyHanded(history,root)<packet.revision)mark(receipt,'stale');
  }
  const reviews=history.filter(e=>e.kind==='packet_review');
  for(const review of reviews)mark(review,'review');
  const packets=new Map<string,Entry>();
  for(const packet of history.filter(e=>e.kind==='billing_packet')){
    mark(packet,'review');
    packets.set(authorityRoot(source(history,packet.values.terms)),packet);
  }
  let awaitingReview=0,awaitingInvoice=0;
  const awaitingReconciliation=invoices.length-matches.size;
  let readyToHandoff=holds.length?0:[...matches.keys()].filter(id=>!handedReviews.has(id)).length;
  // A hold is a temporary gate. It is not a change to the evidence underneath a packet.
  const withoutHolds=holds.length?history.filter(e=>e.kind!=='billing_hold'&&e.kind!=='hold_release'):history;
  for(const [root,packet] of packets){
    const review=reviews.find(e=>e.values.packet===packet.id);
    if(review&&handedReviews.has(review.id))continue;
    if(review&&invoices.some(e=>e.values.review===review.id))continue;
    if(packet.revision<=previouslyHanded(history,root))continue;
    if(review?.values.decision==='Return for correction'||reviewProblem(withoutHolds,packet)){mark(packet,'stale');continue;}
    if(!review)awaitingReview++;
    else if(review.values.decision==='Approved'){
      if(BigInt(review.amountCents??'0')>0n)awaitingInvoice++;
      else if(!holds.length)readyToHandoff++;
    }
  }

  const sources=history.map(e=>{
    const membership=[...categories.get(e.id)!];if(!membership.length)membership.push('evidence');
    return {id:e.id,kind:e.kind,title:forms.get(e.kind)??e.kind,stream:e.ticketRevision?'commercial' as const:'field' as const,
      revision:e.revision,sha256:e.sha256,amountCents:e.amountCents??null,category:membership[0]!,categories:membership};
  }).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const total=(entries:Entry[])=>sumCents(entries).toString();
  const invoice=sumCents(invoices),credit=sumCents(credits);
  const totals={actualCents:total(costs),chargeCents:total(charges),absorbedCents:total(absorbed),unallocatedCents:total(unallocated),
    observedInvoiceCents:invoice.toString(),observedCreditCents:credit.toString(),observedNetCents:(invoice-credit).toString()};
  const counts={unpriced:unpriced.length,unallocated:unallocated.length,held:holds.length,stale:sources.filter(s=>s.categories.includes('stale')).length,
    awaitingReview,awaitingInvoice,awaitingReconciliation,readyToHandoff,handedOff:handedReviews.size,reconciled:matches.size};
  const flags=Object.entries({unpriced:counts.unpriced,unallocated:counts.unallocated,held:counts.held,stale:counts.stale,
    awaiting_review:awaitingReview,awaiting_invoice:awaitingInvoice,awaiting_reconciliation:awaitingReconciliation,
    ready_to_handoff:readyToHandoff,handed_off:counts.handedOff,reconciled:counts.reconciled})
    .filter(([,count])=>count>0).map(([name])=>name);
  const actualByKind=Object.fromEntries(costKinds.map(kind=>[kind,total(costs.filter(e=>e.kind===kind))]));
  const absorbedByKind=Object.fromEntries(absorbedKinds.map(kind=>[kind,total(absorbed.filter(e=>e.kind===kind))]));
  const positionSha256=proposalHash({version:1,jobId,ticketId,...heads});
  return {report:{jobId,ticketId,...heads,positionSha256,totals,counts,flags,actualByKind,absorbedByKind,sourceCount:sources.length},sources};
}
