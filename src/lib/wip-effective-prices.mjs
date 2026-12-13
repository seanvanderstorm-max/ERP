import {validDueDate} from './claim-worksheet-questions.mjs';
import {digest,validPin} from './collection-applications.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
import {validBasePin} from './wip-contract-facts.mjs';
import {bridgePath,signedCents,validBridgeSource} from './wip-price-bridge.mjs';

export const periodBasis={assigned:'Policy assigned at cutoff',same_contract:'Reconstructed from the later signed contract',before_contract:'Before the signed contract'};
export const movementKinds={entered:'Entered approved price',revised:'Signed change revised',removed:'Removed from this basis',unchanged:'Unchanged'};
const nullableCents=v=>v===null||signedCents(v);
const sourceDelta=(a,b)=>a===null||b===null?null:(BigInt(b)-BigInt(a)).toString();
function validPeriod(p,job,cutoff){
  if(!p||p.cutoff!==cutoff||!Object.hasOwn(periodBasis,p.basis)||![p.openingCents,p.changeTotalCents,p.closingCents].every(nullableCents))return false;
  if(p.base!==null&&!validBasePin(p.base,job)||p.assignment!==null&&!validPin(p.assignment)||p.saved!==null&&(!validPin(p.saved)||!signedCents(p.saved.closingCents)||
    p.saved.apiPath!==bridgePath(job,cutoff)+'/revisions/'+p.saved.revision))return false;
  if(p.basis==='before_contract')return p.base===null&&p.openingCents===null&&p.changeTotalCents===null&&p.closingCents===null;
  return !!p.base&&p.openingCents===p.base.originalAmountCents&&p.base.signedDate<=cutoff&&(p.basis!=='assigned'||Boolean(p.assignment))&&
    (p.changeTotalCents===null?p.closingCents===null:p.closingCents===(BigInt(p.openingCents)+BigInt(p.changeTotalCents)).toString());
}
export async function effectivePriceReport(r,job,fromDate,toDate){
  if(!validDueDate(fromDate)||!validDueDate(toDate)||fromDate>=toDate||r?.jobId!==job.id||r.fromDate!==fromDate||r.toDate!==toDate||r.financialEffect!=='none')return false;
  const c=r.comparison;if(c===null)return true;
  if(!c||!validPeriod(c.from,job,fromDate)||!validPeriod(c.to,job,toDate)||!Array.isArray(c.movements)||!Array.isArray(c.conflicts)||!digest(c.sha256)||
    ![c.claimScope,c.jobScope].every(v=>['available','restricted'].includes(v)))return false;
  const ambiguous=c.conflicts.length>0;
  if(sourceDelta(c.from.openingCents,c.to.openingCents)!==c.openingDeltaCents||(ambiguous?null:sourceDelta(c.from.changeTotalCents,c.to.changeTotalCents))!==c.changeDeltaCents||
    (ambiguous?null:sourceDelta(c.from.closingCents,c.to.closingCents))!==c.closingDeltaCents)return false;
  let before=0n,after=0n;const keys=new Set();
  for(const m of c.movements){
    if(!m||typeof m.key!=='string'||!m.key||keys.has(m.key)||!Object.hasOwn(movementKinds,m.kind)||!m.before&&!m.after)return false;
    for(const [s,p] of [[m.before,c.from],[m.after,c.to]])if(s!==null&&(!validBridgeSource(s,job)||s.effectiveDate>p.cutoff||s.baseSha256!==p.base?.sha256))return false;
    if(m.beforeCents!==(m.before?.amountCents??'0')||m.afterCents!==(m.after?.amountCents??'0')||sourceDelta(m.beforeCents,m.afterCents)!==m.deltaCents)return false;
    if(m.before===null?m.kind!=='entered':m.after===null?m.kind!=='removed':!['revised','unchanged'].includes(m.kind))return false;
    keys.add(m.key);before+=BigInt(m.beforeCents);after+=BigInt(m.afterCents);
  }
  if(!ambiguous&&(c.from.changeTotalCents!==null&&before.toString()!==c.from.changeTotalCents||c.to.changeTotalCents!==null&&after.toString()!==c.to.changeTotalCents))return false;
  const {sha256,...d}=c;return await handoffReportHash(d)===sha256;
}
