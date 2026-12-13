import type {CommercialSource as Entry} from './forms.js';
import {source,isActiveCost} from './cost-math.js';
import {activeHolds,authorityRoot,chargeKinds,scopeLines,sumCents,termsProblem} from './billing-rules.js';

function billedRoot(history:Entry[],invoice:Entry){
  const review=source(history,invoice.values.review),packet=source(history,review.values.packet);
  return {root:authorityRoot(source(history,packet.values.terms)),through:packet.revision};
}
export function previouslyHanded(history:Entry[],root:string){
  let revision=0;
  for(const e of history){
    if(e.kind==='invoice_observed'){
      const prior=billedRoot(history,e);
      if(prior.root===root)revision=Math.max(revision,prior.through);
    }else if(e.kind==='controller_handoff'&&e.values.review&&
      !history.some(r=>r.kind==='handoff_receipt'&&r.values.handoff===e.id&&r.values.outcome==='Returned for correction')){
      const packet=source(history,source(history,e.values.review).values.packet);
      if(authorityRoot(source(history,packet.values.terms))===root)revision=Math.max(revision,packet.revision);
    }
  }
  return revision;
}
export function packetPosition(history:Entry[],terms:Entry){
  const root=authorityRoot(terms),through=previouslyHanded(history,root);
  const lines=scopeLines(history,root).filter(e=>e.revision>through&&
    (e.kind!=='fixed_cost_allocation'||source(history,e.values.fee).revision>through));
  const amount=sumCents(lines.filter(e=>chargeKinds.includes(e.kind))).toString();
  const stale=lines.some(e=>e.values.cost&&!isActiveCost(history,source(history,e.values.cost)));
  return {lines,amount,stale};
}
export function packetProblem(history:Entry[],terms:Entry){
  const issue=termsProblem(history,terms);if(issue)return issue;
  if(activeHolds(history).length)return 'Resolve the ticket billing hold before releasing a packet.';
  const result=packetPosition(history,terms);
  if(!result.lines.length)return 'This scope has no new billing dispositions for the packet.';
  if(result.stale)return 'Correct lines that rely on voided cost evidence before preparing the packet.';
}
export function reviewProblem(history:Entry[],packet:Entry){
  const terms=source(history,packet.values.terms),problem=packetProblem(history,terms);
  if(problem)return problem;
  const latest=history.findLast(e=>!e.ticketRevision);
  if(latest?.sha256!==packet.ticketSha256)return 'Field evidence changed. Prepare a fresh packet.';
  const change=history.some(e=>e.ticketRevision&&e.revision>packet.revision&&
    !['packet_review','billing_hold','hold_release','invoice_reconcile','credit_observed','handoff_receipt'].includes(e.kind));
  if(change)return 'Financial evidence changed. Prepare a fresh packet.';
  if(packetPosition(history,terms).amount!==packet.amountCents)return 'The current packet amount differs from the prepared amount.';
}
export function approvedProblem(history:Entry[],review:Entry){
  if(review.values.decision!=='Approved')return 'Select an approved packet review.';
  return reviewProblem(history,source(history,review.values.packet));
}
