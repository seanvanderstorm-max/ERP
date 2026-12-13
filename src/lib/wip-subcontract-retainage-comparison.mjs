import {validDueDate} from './claim-worksheet-questions.mjs';
import {digest,eventPin,same,uid,validPin} from './collection-applications.mjs';
import {amendmentText,signatureEvidence,validBaseEvidence} from './customer-amendments.mjs';
import {dollarsToCents} from './supplement-format.mjs';
import {forecastText,inputDollars} from './wip-forecast.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
export const payableSourcesPath=j=>'/v1/jobs/'+j.id+'/wip-workpaper/subcontract-retainage-sources';
export const payableComparisonPath=(j,day)=>'/v1/jobs/'+j.id+'/wip-workpaper/subcontract-retainage/'+day;
export const payableFields=[['sourceSystem','Payable source system',100],['accountReference','Payable account reference',160],['vendor','Subcontract vendor',160],['agreementReference','Subcontract agreement reference',160],
  ['documentKey','Payable document key',160],['reference','Payable document reference',160],['lineReference','Payable line reference',100]];
const cents=n=>typeof n==='string'&&/^(0|[1-9]\d*)$/.test(n),positive=n=>cents(n)&&n!=='0',text=v=>typeof v==='string'&&!!v.trim();
const target=p=>p&&uid(p.sourceId)&&Number.isSafeInteger(p.revision)&&p.revision>0&&digest(p.sha256);
const validFacts=d=>!!d&&payableFields.every(([k])=>text(d[k]))&&text(d.description)&&validDueDate(d.sourceDate)&&positive(d.amountCents)&&
  (d.kind==='hold'?positive(d.grossPayableCents)&&BigInt(d.grossPayableCents)>=BigInt(d.amountCents)&&d.original===null:d.kind==='release'&&d.grossPayableCents===null&&!!target(d.original));
export const payableLabel=d=>d.reference+' · '+d.lineReference;
export function payableDraft(e){
  const d=e?.data;return {...Object.fromEntries(payableFields.map(([k])=>[k,d?.[k]??''])),kind:d?.kind??'hold',sourceDate:d?.sourceDate??'',gross:inputDollars(d?.grossPayableCents),amount:inputDollars(d?.amountCents),
    original:d?.original??null,description:d?.description??'',evidence:{kind:'external_reference',reference:'',sha256:''},reason:''};
}
export function payableCommand(e,d,today){
  const cmd={action:'record_subcontract_retainage',expectedRevision:e?.revision??0,expectedSha256:e?.sha256??null,...Object.fromEntries(payableFields.map(([k,l,n])=>[k,amendmentText(d[k],n,l.toLowerCase())])),
    kind:d.kind,sourceDate:d.sourceDate,amountCents:dollarsToCents(d.amount.trim()),grossPayableCents:d.kind==='hold'?dollarsToCents(d.gross.trim()):null,original:d.kind==='hold'?null:d.original,
    description:forecastText(d.description,1000,'the payable description'),evidence:signatureEvidence(d.evidence),reason:e?amendmentText(d.reason,500,'the source correction reason'):null};
  if(!validFacts(cmd)||cmd.sourceDate>today||cmd.amountCents.length>15||(cmd.grossPayableCents?.length??0)>15)throw Error('Use a positive sourced amount through today, within the gross payable for a hold, and select the verified original for a release.');return cmd;
}
export async function validPayableEvent(e,j){
  if(!validPin(e)||!uid(e.sourceId)||e.jobId!==j.id||e.branchId!==j.branchId||e.customerId!==j.customerId||!text(e.actor)||!Number.isFinite(Date.parse(e.createdAt))||
    (e.revision===1?e.previousSha256!==null:!digest(e.previousSha256))||e.financialEffect!=='none'||!validFacts(e.data)||!validBaseEvidence(e.data.evidence))return false;
  if(e.action==='record_subcontract_retainage'){if(e.status!=='pending'||e.review!==null)return false;}
  else if(e.action!=='review_subcontract_retainage'||!['verify','return'].includes(e.review?.decision)||!validPin(e.review.proposed)||e.review.proposed.sha256!==e.previousSha256||e.review.proposed.revision!==e.revision-1||!text(e.review.reason)||e.status!==(e.review.decision==='verify'?'verified':'returned'))return false;
  const {sha256,...body}=e;return await handoffReportHash(body)===sha256;
}
export function validPayableRow(s,j,day){
  return validPin(s)&&uid(s.sourceId)&&s.jobId===j.id&&s.branchId===j.branchId&&s.customerId===j.customerId&&s.sourceKind==='external_subcontract_retainage'&&s.bookStatus==='externally_recorded'&&
    digest(s.economicKey)&&validFacts(s)&&s.sourceDate<=day&&s.apiPath===payableSourcesPath(j)+'/'+s.sourceId+'/revisions/'+s.revision;
}
export function validHoldBalance(v){return v&&[v.heldCents,v.releasedCents,v.remainingHeldCents].every(cents)&&v.incrementalCostCents==='0'&&BigInt(v.heldCents)-BigInt(v.releasedCents)===BigInt(v.remainingHeldCents);}
export function validPayableGroup(g,j,day){
  if(!digest(g?.key)||!Array.isArray(g.reports)||!g.reports.length||!g.reports.every(s=>validPayableRow(s,j,day)&&s.economicKey===g.key))return false;
  if(g.status==='conflict')return g.source===null&&text(g.reason)&&g.balance===null;
  return g.status==='available'&&validPayableRow(g.source,j,day)&&g.reports.some(s=>same(eventPin(s),eventPin(g.source)))&&
    (g.source.kind==='hold'?g.balance===null||validHoldBalance(g.balance)&&g.balance.heldCents===g.source.amountCents:g.balance===null&&digest(g.originalKey));
}
export function validPayableComparison(r,j,day){
  return r?.jobId===j.id&&r.cutoff===day&&r.financialEffect==='none'&&['available','restricted'].includes(r.scope?.external)&&typeof r.complete==='boolean'&&
    (r.complete?validHoldBalance(r.totals)&&cents(r.totals.grossPayableCents)&&BigInt(r.totals.grossPayableCents)>=BigInt(r.totals.heldCents):r.totals===null);
}
