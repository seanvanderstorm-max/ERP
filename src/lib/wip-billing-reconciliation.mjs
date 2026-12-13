import {validDueDate} from './claim-worksheet-questions.mjs';
import {digest,eventPin,same,uid,validPin} from './collection-applications.mjs';
import {amendmentText,signatureEvidence,validBaseEvidence} from './customer-amendments.mjs';
import {forecastText,inputDollars} from './wip-forecast.mjs';
import {signedCents} from './wip-price-bridge.mjs';
import {signedDollarsToCents} from './supplement-format.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
export const billingSourcesPath=j=>'/v1/jobs/'+j.id+'/wip-workpaper/billing-sources';
export const billingsPath=(j,d)=>'/v1/jobs/'+j.id+'/wip-workpaper/billings/'+d;
export const billingFields=[['sourceSystem','Billing source system',100],['accountReference','Billing account reference',160],['documentKey','Billing document key',160],['reference','Billing document reference',160],['lineReference','Billing line reference',100]];
export const billingKinds={invoice:'Invoice',credit:'Credit',reversal:'Reversal'};
export const billingAmounts={invoiceGrossCents:'Gross invoices',creditGrossCents:'Gross credits',reversalGrossCents:'Gross reversals',grossBilledCents:'Gross billed',retainedIncludedCents:'Retainage included in gross',taxCents:'Billing tax',netDueBeforePaymentsCents:'Net due before payments'};
export const billingLabel=s=>s.reference+' · '+s.lineReference;
const text=v=>typeof v==='string'&&!!v.trim();
const hash=async v=>{const {sha256,...body}=v;return await handoffReportHash(body)===sha256;};
const stamp=(e,j)=>validPin(e)&&e.jobId===j.id&&e.customerId===j.customerId&&e.branchId===j.branchId&&text(e.actor)&&Number.isFinite(Date.parse(e.createdAt))&&e.financialEffect==='none'&&(e.revision===1?e.previousSha256===null:digest(e.previousSha256));
const originalRef=p=>p&&uid(p.sourceId)&&Number.isSafeInteger(p.revision)&&p.revision>0&&digest(p.sha256);
function validBillingFacts(d){
  if(!d||!billingFields.every(([k])=>text(d[k]))||!Object.hasOwn(billingKinds,d.kind)||!validDueDate(d.billingDate)||!text(d.description)||![d.grossCents,d.retainedCents,d.taxCents].every(signedCents))return false;
  const g=BigInt(d.grossCents),r=BigInt(d.retainedCents),t=BigInt(d.taxCents);
  if(g===0n&&t===0n||g*t<0n||(g>=0n?r<0n||r>g:r>0n||r<g))return false;
  return d.kind==='reversal'?!!originalRef(d.reverses):d.reverses===null&&(d.kind==='invoice'?g>=0n&&t>=0n:g<=0n&&t<=0n);
}
export function billingDraft(e){
  const d=e?.data;return {...Object.fromEntries(billingFields.map(([k])=>[k,d?.[k]??''])),kind:d?.kind??'invoice',billingDate:d?.billingDate??'',description:d?.description??'',
    gross:inputDollars(d?.grossCents),retained:inputDollars(d?.retainedCents??'0'),tax:inputDollars(d?.taxCents??'0'),reverses:d?.reverses??null,evidence:{kind:'external_reference',reference:'',sha256:''},reason:''};
}
export function billingSourceCommand(e,d,today){
  const c={action:'record_billing_line',expectedRevision:e?.revision??0,expectedSha256:e?.sha256??null,...Object.fromEntries(billingFields.map(([k,l,n])=>[k,amendmentText(d[k],n,l.toLowerCase())])),
    billingDate:d.billingDate,kind:d.kind,reverses:d.kind==='reversal'?d.reverses:null,description:forecastText(d.description,1000,'the billed line description'),grossCents:signedDollarsToCents(d.gross.trim()),
    retainedCents:signedDollarsToCents(d.retained.trim()),taxCents:signedDollarsToCents(d.tax.trim()),evidence:signatureEvidence(d.evidence),reason:e?amendmentText(d.reason,500,'the billing correction reason'):null};
  if(!validBillingFacts(c)||c.billingDate>today||[c.grossCents,c.retainedCents,c.taxCents].some(n=>n.replace('-','').length>15))throw Error('Check the sourced date, the signs of invoice or credit amounts, included retainage, and the original line for a reversal.');
  return c;
}
export async function validBillingEvent(e,j){
  if(!stamp(e,j)||!uid(e.sourceId)||!validBillingFacts(e.data)||!validBaseEvidence(e.data.evidence))return false;
  if(e.action==='record_billing_line'){if(e.status!=='pending'||e.review!==null)return false;}
  else if(e.action!=='review_billing_line'||!validPin(e.review?.proposed)||e.review.proposed.sha256!==e.previousSha256||e.review.proposed.revision!==e.revision-1||
    !text(e.review.reason)||!['verify','return'].includes(e.review.decision)||e.status!==(e.review.decision==='verify'?'verified':'returned'))return false;
  return hash(e);
}
export function validBillingRow(s,j,day){
  return validPin(s)&&s.jobId===j.id&&s.branchId===j.branchId&&s.customerId===j.customerId&&uid(s.sourceId)&&digest(s.economicKey)&&validBillingFacts(s)&&s.billingDate<=day&&
    s.sourceKind==='external_billing'&&s.bookStatus==='externally_recorded'&&s.apiPath===billingSourcesPath(j)+'/'+s.sourceId+'/revisions/'+s.revision;
}
export function validBillingGroup(g,j,day){
  if(!digest(g?.key)||!Array.isArray(g.reports)||!g.reports.length||!g.reports.every(s=>validBillingRow(s,j,day)&&s.economicKey===g.key))return false;
  return g.status==='conflict'?g.source===null&&text(g.reason):g.status==='available'&&validBillingRow(g.source,j,day)&&g.reports.some(s=>same(eventPin(s),eventPin(g.source)));
}
export function validBillingTotals(t){
  if(!t||!Object.keys(billingAmounts).every(k=>signedCents(t[k])))return false;
  return BigInt(t.invoiceGrossCents)+BigInt(t.creditGrossCents)+BigInt(t.reversalGrossCents)===BigInt(t.grossBilledCents)&&
    BigInt(t.grossBilledCents)-BigInt(t.retainedIncludedCents)+BigInt(t.taxCents)===BigInt(t.netDueBeforePaymentsCents);
}
export async function validBillings(e,j,day){
  if(!stamp(e,j)||e.cutoff!==day||e.action!=='save_billing_reconciliation'||!digest(e.previewSha256)||!validBaseEvidence(e.evidence)||!text(e.sourceReference)||!validBillingTotals(e.totals)||
    !Array.isArray(e.items)||!e.items.every(i=>validBillingGroup(i,j,day)&&i.status==='available')||new Set(e.items.map(i=>i.key)).size!==e.items.length)return false;
  const totals={invoice:0n,credit:0n,reversal:0n,retained:0n,tax:0n};
  for(const {source:s} of e.items){totals[s.kind]+=BigInt(s.grossCents);totals.retained+=BigInt(s.retainedCents);totals.tax+=BigInt(s.taxCents);}
  return String(totals.invoice)===e.totals.invoiceGrossCents&&String(totals.credit)===e.totals.creditGrossCents&&String(totals.reversal)===e.totals.reversalGrossCents&&
    String(totals.retained)===e.totals.retainedIncludedCents&&String(totals.tax)===e.totals.taxCents&&await hash(e);
}
export function saveBillings(r,d){
  if(!r.canSave||r.preview.conflicts)throw Error('Resolve conflicting billing lines before saving this cutoff.');
  return {action:'save_billing_reconciliation',expectedRevision:r.revision,expectedSha256:r.sha256,previewSha256:r.preview.sha256,sourceReference:amendmentText(d.reference,200,'the cutoff source reference'),
    reason:r.revision?amendmentText(d.reason,500,'the billing reconciliation revision reason'):null,evidence:signatureEvidence(d.evidence)};
}
