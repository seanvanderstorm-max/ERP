import {applicationSource,digest,eventPin,money,same,uid,validApplicationFacts,validPin,validSourceOrigin} from './collection-applications.mjs';
import {collectionText} from './mortgage-endorsements.mjs';
import {dollarsToCents} from './supplement-format.mjs';

const text=(v,max)=>typeof v==='string'&&v.trim()===v&&v.length>0&&v.length<=max&&!/\p{Cc}/u.test(v);
const stamp=e=>({event:eventPin(e),actor:e.actor,createdAt:e.createdAt});
const audit=e=>e&&validPin(e.event)&&typeof e.actor==='string'&&e.actor.trim()&&Number.isFinite(Date.parse(e.createdAt));
function accepted(d){
  return d&&uid(d.matchId)&&uid(d.decisionId)&&uid(d.filingId)&&validPin(d.decision)&&d.decisionId===d.decision.id&&applicationSource(d.source)&&validApplicationFacts(d.application)&&
    validSourceOrigin(d.application,d.source)&&d.application.payerRole==='carrier'&&money(d.amountCents)&&d.amountCents!=='0'&&BigInt(d.amountCents)<=BigInt(d.application.appliedCents)&&text(d.sourceReference,200);
}
export function validReceiptMatchEvent(e){
  const d=e?.data;if(!d)return false;
  return e.action==='match_decision_receipt'?accepted(d)&&e.id===d.matchId:e.action==='void_decision_match'&&uid(d.matchId)&&digest(d.matchSha256)&&text(d.reason,500)&&text(d.sourceReference,200);
}
export function validReceiptMatches(state,decisions){
  if(!Array.isArray(state?.items)||!Array.isArray(state.byDecision))return false;
  const byId=new Map((decisions?.items??[]).map(d=>[d.decisionId,d])),totals=new Map(),sources=new Map(),seen=new Set();
  for(const m of state.items){
    const d=byId.get(m?.decisionId);
    if(!d||!audit(m)||!accepted(m)||m.event.id!==m.matchId||m.event.revision<=d.event.revision||seen.has(m.matchId)||m.filingId!==d.filingId||!same(m.decision,d.event))return false;
    seen.add(m.matchId);
    if(m.status==='voided'){
      if(!audit(m.voided)||m.voided.event.revision<=m.event.revision||!text(m.voided.reason,500)||!text(m.voided.sourceReference,200))return false;continue;
    }
    if(m.status!=='recorded'||m.voided!==null||d.status!=='recorded')return false;
    const amount=BigInt(m.amountCents),key=m.source.kind==='external'?m.source.sourceId:m.source.applicationId+':'+m.source.invoiceId;
    totals.set(d.decisionId,(totals.get(d.decisionId)??0n)+amount);sources.set(key,(sources.get(key)??0n)+amount);
    if(sources.get(key)>BigInt(m.application.appliedCents))return false;
  }
  const approvals=[...byId.values()].filter(d=>d.status==='recorded'&&d.approvedCents!=='0');
  if(approvals.length!==state.byDecision.length)return false;
  return approvals.every((d,i)=>{
    const b=state.byDecision[i],matched=totals.get(d.decisionId)??0n,open=BigInt(d.approvedCents)-matched;
    return b&&open>=0n&&b.decisionId===d.decisionId&&b.filingId===d.filingId&&same(b.decision,d.event)&&b.approvedCents===d.approvedCents&&
      b.matchedCents===String(matched)&&b.remainingCents===String(open);
  });
}
export function verifyReceiptMatchHistory(state,decisions,events){
  const matches=events.filter(e=>['match_decision_receipt','void_decision_match'].includes(e.action));if(!state)return !matches.length;
  if(!validReceiptMatches(state,decisions))return false;
  const rows=new Map();
  for(const e of matches){
    if(!validReceiptMatchEvent(e))return false;const d=e.data;
    if(e.action==='match_decision_receipt'){if(rows.has(d.matchId))return false;rows.set(d.matchId,{...d,...stamp(e),status:'recorded',voided:null});}
    else{
      const row=rows.get(d.matchId);if(row?.status!=='recorded'||row.event.sha256!==d.matchSha256)return false;
      row.status='voided';row.voided={reason:d.reason,sourceReference:d.sourceReference,...stamp(e)};
    }
  }
  return same([...rows.values()],state.items);
}
export function receiptMatchCommand(report,form,candidate){
  const head={action:form.action,expectedRevision:report.revision,expectedSha256:report.sha256};
  if(!report.canManageReceiptMatches)throw Error('Refresh your collection and accounting access before matching a receipt.');
  if(form.action==='void_decision_match'){
    const m=report.receiptMatches.items.find(m=>m.matchId===form.matchId);
    if(m?.status!=='recorded'||m.event.sha256!==form.matchSha256)throw Error('Choose the current receipt match to correct.');
    return {...head,matchId:m.matchId,matchSha256:m.event.sha256,reason:collectionText(form.reason,500,'the correction reason'),sourceReference:collectionText(form.sourceReference,200,'the correction source')};
  }
  const decision=report.receiptMatches.byDecision.find(d=>d.decisionId===form.decisionId);
  if(form.action!=='match_decision_receipt'||!candidate||candidate.payerRole!=='carrier'||!decision||decision.decision.sha256!==form.decisionSha256||!same(form.source,candidate.source))throw Error('Choose a carrier approval and an exact eligible accounting application.');
  if(report.receiptMatches.items.some(m=>m.status==='recorded'&&m.decisionId===decision.decisionId&&same(m.source,candidate.source)))
    throw Error('This application already has an active match to the selected approval. Review that match before correcting it.');
  const amountCents=dollarsToCents(form.amount.trim());if(!money(amountCents)||amountCents==='0'||BigInt(amountCents)>BigInt(decision.remainingCents)||BigInt(amountCents)>BigInt(candidate.availableCents))
    throw Error('Enter a positive match within both the remaining carrier approval and the available receipt application.');
  return {...head,decisionId:decision.decisionId,decisionSha256:decision.decision.sha256,source:candidate.source,amountCents,sourceReference:collectionText(form.sourceReference,200,'the match source')};
}
