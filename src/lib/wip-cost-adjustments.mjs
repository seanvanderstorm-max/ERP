import {validDueDate} from './claim-worksheet-questions.mjs';
import {digest,same,validPin} from './collection-applications.mjs';
import {validBaseEvidence,signatureEvidence} from './customer-amendments.mjs';
import {classPath,dispositions,permittedDispositions,validClassTotals} from './wip-cost-classification.mjs';
import {verifiedCostRow} from './wip-cost-inventory.mjs';
import {signedCents} from './wip-price-bridge.mjs';
import {signedDollarsToCents} from './supplement-format.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
export const adjustmentsPath=(job,day)=>classPath(job,day)+'/adjustments';
export const adjustmentKinds={reverse:'Reverse cost',reclassify:'Reclassify cost'};
export const bucketNames={...dispositions,reversed:'Reversed cost'};
export const bucketKey=b=>JSON.stringify([b.disposition,b.ruleCode]);
const clsPin=(v,job,cutoff)=>validPin(v)&&v.apiPath===classPath(job,cutoff)+'/revisions/'+v.revision;
const validBucket=b=>b&&Object.hasOwn(bucketNames,b.disposition)&&(b.ruleCode===null||typeof b.ruleCode==='string')&&signedCents(b.amountCents);
const sum=(a,b)=>String(BigInt(a)+BigInt(b));
export function adjustedCostTotals(original,adjusted,reversed){return validClassTotals(original)&&validClassTotals(adjusted)&&signedCents(reversed)&&
  sum(adjusted.sourceCents,reversed)===original.sourceCents;}
export async function verifiedAdjustment(e,job,cutoff){
  if(!validPin(e)||e.jobId!==job.id||e.branchId!==job.branchId||e.customerId!==job.customerId||e.cutoff!==cutoff||!clsPin(e.classification,job,cutoff)||
    (e.revision===1?e.previousSha256!==null:!digest(e.previousSha256))||!validBaseEvidence(e.evidence)||!validDueDate(e.adjustmentDate)||e.adjustmentDate>cutoff||
    !e.reason?.trim()||!e.actor||!Number.isFinite(Date.parse(e.createdAt))||e.financialEffect!=='none'||!validClassTotals(e.adjustedTotals)||!signedCents(e.reversedCents)||!Array.isArray(e.legs))return false;
  if(e.action==='close_adjustment_basis'){if(e.source!==null||e.key!==null||e.legs.length)return false;}
  else if(!['adjust_cost','void_cost_adjustment'].includes(e.action)||!verifiedCostRow(e.source,job,cutoff)||e.key!==e.source.economicKey||e.legs.length!==2||!e.legs.every(validBucket)||
    e.legs[0].amountCents==='0'||sum(e.legs[0].amountCents,e.legs[1].amountCents)!=='0'||bucketKey(e.legs[0])===bucketKey(e.legs[1])||
    (e.action==='void_cost_adjustment'?!validPin(e.target):e.target!==null))return false;
  const {sha256,...v}=e;return await handoffReportHash(v)===sha256;
}
export async function verifiedAdjustments(r,job,cutoff,selected){
  if(r?.jobId!==job.id||r.cutoff!==cutoff||r.financialEffect!=='none'||!Number.isSafeInteger(r.revision)||r.revision<0||(r.revision? !digest(r.sha256):r.sha256!==null)||
    !['closed','sourceCurrent','canRecord','canClose','canVoid'].every(k=>typeof r[k]==='boolean')||!Array.isArray(r.events)||!Array.isArray(r.items)||
    r.classification!==null&&(!clsPin(r.classification,job,cutoff)||selected&&r.classification.revision!==selected))return false;
  if(r.restricted)return !r.events.length&&!r.items.length&&!r.canRecord&&!r.canClose&&!r.canVoid;
  if(!r.classification)return !r.items.length&&!r.events.length&&!r.canRecord;
  if(!adjustedCostTotals(r.originalTotals,r.adjustedTotals,r.reversedCents))return false;
  let last=0;for(const e of r.events){if(!await verifiedAdjustment(e,job,cutoff)||e.revision<=last||e.revision>r.revision||!same(e.classification,r.classification))return false;last=e.revision;}
  const sums={eligible:0n,excluded:0n,awaiting_evidence:0n,reversed:0n},seen=new Set();
  for(const v of r.items){
    if(!verifiedCostRow(v.source,job,cutoff)||!Array.isArray(v.buckets)||v.source.economicKey!==v.key||seen.has(v.key)||!Array.isArray(v.applicableRules))return false;
    const buckets=new Set();let total=0n;
    for(const b of v.buckets){if(!validBucket(b)||buckets.has(bucketKey(b)))return false;buckets.add(bucketKey(b));total+=BigInt(b.amountCents);sums[b.disposition]+=BigInt(b.amountCents);}
    if(String(total)!==v.source.amountCents)return false;seen.add(v.key);
  }
  return String(sums.eligible)===r.adjustedTotals.eligibleCents&&String(sums.excluded)===r.adjustedTotals.excludedCents&&String(sums.awaiting_evidence)===r.adjustedTotals.awaitingEvidenceCents&&String(sums.reversed)===r.reversedCents;
}
export function adjustmentCommand(r,action,selected,d,cutoff){
  const permitted=action==='adjust_cost'?r.canRecord:action==='void_cost_adjustment'?r.canVoid:r.canClose;
  if(!permitted||r.closed||!r.classification||!validDueDate(d.adjustmentDate)||d.adjustmentDate>cutoff)throw Error('Choose a reviewable classification and an actual adjustment date through the cutoff.');
  const reason=d.reason.trim().replace(/\r\n?/g,'\n');if(!reason||reason.length>1000||/\p{Cc}/u.test(reason.replaceAll('\n','')))throw Error('Enter the cost adjustment reason in up to 1,000 characters.');
  const body={action,expectedRevision:r.revision,expectedSha256:r.sha256,classificationRevision:r.classification.revision,classificationSha256:r.classification.sha256,adjustmentDate:d.adjustmentDate,reason,evidence:signatureEvidence(d.evidence)};
  if(action==='close_adjustment_basis')return body;
  if(action==='void_cost_adjustment'){if(!selected||selected.action!=='adjust_cost')throw Error('Choose an original cost adjustment.');return {...body,targetId:selected.id,targetSha256:selected.sha256};}
  const from=selected?.buckets.find(b=>bucketKey(b)===d.from&&b.disposition!=='reversed'),n=signedDollarsToCents(d.amount.trim().replace(/^\+/,'')),amount=BigInt(n);
  if(!from||!Object.hasOwn(adjustmentKinds,d.kind)||!amount||(amount<0n)!==(BigInt(from.amountCents)<0n))throw Error('Select a source bucket and enter a nonzero amount with the same sign as the original.');
  if(amount<0n?amount<BigInt(from.amountCents):amount>BigInt(from.amountCents))throw Error('The adjustment exceeds the signed amount remaining in the selected bucket.');
  const toRuleCode=d.kind==='reverse'?null:d.toRule||null,toDisposition=d.kind==='reverse'?null:d.toDisposition;
  if(d.kind==='reclassify'){
    const rule=selected.applicableRules.find(v=>v.code===toRuleCode);
    if(!rule&&selected.applicableRules.length||!permittedDispositions(rule).includes(toDisposition)||from.disposition===toDisposition&&from.ruleCode===toRuleCode)throw Error('Choose a different permitted destination bucket under an applicable policy rule.');
  }
  return {...body,key:selected.key,kind:d.kind,amountCents:n,fromDisposition:from.disposition,fromRuleCode:from.ruleCode,toDisposition,toRuleCode};
}
