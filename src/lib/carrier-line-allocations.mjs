import {centsToDollars,dollarsToCents} from './supplement-format.mjs';
import {scopeLineLabel} from './claim-roof-location.mjs';

export const buckets={approvedCents:'Approved',deniedCents:'Denied',unresolvedCents:'Unresolved'};
export const allocationKey=line=>JSON.stringify([line.linkId,line.code]);
export const allocationLabel=line=>line.code===null?'Manually submitted remainder':scopeLineLabel(line);
const cents=v=>typeof v==='string'&&/^(0|[1-9]\d{0,17})$/.test(v);
const hash=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const emptyTotals=()=>({requestedCents:0n,approvedCents:0n,deniedCents:0n,unresolvedCents:0n});
const fields=Object.keys(buckets);
const setIdentity=line=>line.linkId===null&&line.code===null||typeof line.linkId==='string'&&typeof line.code==='string'&&Boolean(line.code);
export function allocationTotals(lines){
  const total=emptyTotals();
  for(const line of lines){
    for(const field of fields){if(!cents(line[field]))throw Error('Enter a nonnegative USD amount in each decision column.');
      const n=BigInt(line[field]);total[field]+=n;total.requestedCents+=n;}
  }
  return Object.fromEntries(Object.entries(total).map(([k,v])=>[k,String(v)]));
}
function verifyBalances(report,lines){
  if(lines.length!==report.candidates.length)throw Error('Review every submitted line.');
  const candidates=new Map(report.candidates.map(c=>[allocationKey(c),c]));
  for(const line of lines){
    const key=allocationKey(line),candidate=candidates.get(key);
    if(!candidate)throw Error('The submitted line list has changed.');candidates.delete(key);
    const subtotal=allocationTotals([line]).requestedCents;
    if(report.coverageStatus==='over_requested'?BigInt(subtotal)>BigInt(candidate.requestedCents):subtotal!==candidate.requestedCents)
      throw Error('The portions for '+allocationLabel(candidate)+(report.coverageStatus==='over_requested'?' exceed its submitted face amount.':' must add up to its submitted amount.'));
  }
  const totals=allocationTotals(lines),d=report.determination;
  if(totals.requestedCents!==d.requestedCents||totals.approvedCents!==d.approvedCents)
    throw Error('The allocated request and approved total must match the carrier determination.');
  if(d.decision==='denial'&&totals.unresolvedCents!=='0')throw Error('Assign the balance of a denied determination to Denied.');
  return totals;
}
export function allocationDraft(report){
  return {note:'',lines:report.candidates.map(c=>{
    const existing=report.latest?.lines.find(l=>allocationKey(l)===allocationKey(c));
    return {...c,...Object.fromEntries(fields.map(f=>[f,existing?centsToDollars(existing[f]):'']))};
  })};
}
export function draftAllocationLines(draft){
  return draft.lines.map(l=>({linkId:l.linkId,code:l.code,...Object.fromEntries(fields.map(f=>[f,dollarsToCents(l[f].trim()||'0')]))}));
}
export function allocationRequest(report,draft){
  const lines=draftAllocationLines(draft),note=draft.note.trim();verifyBalances(report,lines);
  if(!note||note.length>500||/\p{Cc}/u.test(note))throw Error('Enter a single-line allocation evidence note of up to 500 characters.');
  return {determinationRevision:report.determination.revision,determinationSha256:report.determination.sha256,
    expectedRevision:report.revision,expectedSha256:report.sha256,note,lines};
}
export function validAllocationEvent(event,report){
  const d=report.determination;
  if(!event||event.determinationId!==d.id||event.determinationRevision!==d.revision||event.determinationSha256!==d.sha256||
    !Number.isSafeInteger(event.revision)||event.revision<1||!hash(event.sha256)||typeof event.note!=='string'||!event.note.trim()||
    typeof event.actor!=='string'||!Number.isFinite(Date.parse(event.createdAt))||!Array.isArray(event.lines)||!event.totals)return false;
  try{
    const totals=verifyBalances(report,event.lines);
    const candidates=new Map(report.candidates.map(c=>[allocationKey(c),c]));
    return Object.keys(totals).every(k=>event.totals[k]===totals[k])&&event.lines.every(l=>
      l.sourceCents===candidates.get(allocationKey(l)).requestedCents&&l.requestedCents===allocationTotals([l]).requestedCents);
  }catch{return false;}
}
export function validAllocationReport(report,decision){
  if(!report?.determination||!['id','revision','sha256','decision','determinationDate','sourceReference','requestedCents','approvedCents'].every(k=>report.determination[k]===decision[k])||
    !['over_requested','balanced','unlinked_remainder'].includes(report.coverageStatus)||typeof report.currentDetermination!=='boolean'||
    !Number.isSafeInteger(report.revision)||report.revision<0||!Array.isArray(report.candidates)||
    !report.candidates.every(c=>c&&setIdentity(c)&&cents(c.requestedCents))||
    new Set(report.candidates.map(allocationKey)).size!==report.candidates.length)return false;
  const total=report.candidates.reduce((sum,c)=>sum+BigInt(c.requestedCents),0n);
  if(report.coverageStatus==='over_requested'?total<=BigInt(decision.requestedCents):total!==BigInt(decision.requestedCents))return false;
  return report.revision===0?report.sha256===null&&report.latest===null:
    hash(report.sha256)&&report.latest?.sha256===report.sha256&&report.latest.revision===report.revision&&validAllocationEvent(report.latest,report);
}
