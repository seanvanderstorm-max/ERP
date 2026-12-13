import {validDueDate} from './claim-worksheet-questions.mjs';
import {digest,same,uid,validPin} from './collection-applications.mjs';
import {amendmentText,signatureEvidence,validBaseEvidence} from './customer-amendments.mjs';
import {costCategories} from './wip-cost-inventory.mjs';
import {signedCents} from './wip-price-bridge.mjs';
import {dollarsToCents,signedDollarsToCents,centsToDollars} from './supplement-format.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';

export const commitmentPath=j=>'/v1/jobs/'+j.id+'/wip-workpaper/commitments';
export const forecastPath=(j,cutoff)=>'/v1/jobs/'+j.id+'/wip-workpaper/forecasts/'+cutoff;
export const commitmentFields=[['sourceSystem','Commitment system',100],['accountReference','Commitment account reference',160],['vendorName','Commitment vendor',200],['reference','Commitment reference',160],['lineReference','Commitment line reference',100]];
export const commitmentTypes={purchase_order:'Purchase order',subcontract:'Subcontract'};
export const forecastAmounts={actualCents:'Classified actual cost',eligibleActualCents:'Eligible actual cost',commitmentCents:'Remaining commitments',eligibleCommitmentCents:'Eligible commitments',
  remainingEstimateCents:'Remaining estimate',eligibleRemainingEstimateCents:'Eligible remaining estimate',toCompleteCents:'Cost to complete',eligibleToCompleteCents:'Eligible cost to complete',forecastCents:'Estimated final cost',eligibleForecastCents:'Eligible estimated final cost'};
export const overlapAmounts={overlapCents:'Overlap removed',eligibleOverlapCents:'Eligible overlap removed'};
const categories=Object.keys(costCategories),inputs=['eligibleCommitmentCents','remainingEstimateCents','eligibleRemainingEstimateCents'];
const text=s=>typeof s==='string'&&!!s.trim();
export function forecastText(v,n,label){
  const s=v.trim().replace(/\r\n?/g,'\n');if(!s||s.length>n||/\p{Cc}/u.test(s.replaceAll('\n','')))throw Error('Enter '+label+' in up to '+n+' characters.');return s;
}
const unsigned=n=>signedCents(n)&&!n.startsWith('-');
const stamp=(e,j)=>validPin(e)&&e.jobId===j.id&&e.branchId===j.branchId&&e.customerId===j.customerId&&text(e.actor)&&Number.isFinite(Date.parse(e.createdAt))&&e.financialEffect==='none'&&(e.revision===1?e.previousSha256===null:digest(e.previousSha256));
const authentic=async e=>{const {sha256,...body}=e;return await handoffReportHash(body)===sha256;};
const within=(a,b)=>b>=0n?a>=0n&&a<=b:a<=0n&&a>=b;
const sameCategories=rows=>Array.isArray(rows)&&rows.length===categories.length&&categories.every(k=>rows.some(r=>r.category===k));
export const inputDollars=n=>n==null?'':(n.startsWith('-')?'-':'')+centsToDollars(n.replace('-',''));
export function commitmentDraft(e){
  const d=e?.data;return {...Object.fromEntries(commitmentFields.map(([k])=>[k,d?.[k]??''])),kind:d?.kind??'purchase_order',category:d?.category??'',commitmentDate:d?.commitmentDate??'',asOfDate:d?.asOfDate??'',
    committed:inputDollars(d?.committedCents),remaining:inputDollars(d?.remainingCents),description:d?.description??'',evidence:{kind:'external_reference',reference:'',sha256:''},reason:''};
}
export function commitmentCommand(e,d,today){
  const committedCents=dollarsToCents(d.committed.trim()),remainingCents=dollarsToCents(d.remaining.trim());
  if(committedCents.length>15||BigInt(remainingCents)>BigInt(committedCents))throw Error('Enter a remaining amount from zero through the original commitment.');
  if(!Object.hasOwn(commitmentTypes,d.kind)||!Object.hasOwn(costCategories,d.category)||!validDueDate(d.commitmentDate)||!validDueDate(d.asOfDate)||d.asOfDate<d.commitmentDate||d.asOfDate>today)throw Error('Choose the commitment type, category and sourced dates through today.');
  return {action:'record_commitment',expectedRevision:e?.revision??0,expectedSha256:e?.sha256??null,...Object.fromEntries(commitmentFields.map(([k,l,n])=>[k,amendmentText(d[k],n,l.toLowerCase())])),
    kind:d.kind,category:d.category,commitmentDate:d.commitmentDate,asOfDate:d.asOfDate,committedCents,remainingCents,description:forecastText(d.description,1000,'the commitment description'),
    evidence:signatureEvidence(d.evidence),reason:e?amendmentText(d.reason,500,'the commitment revision reason'):null};
}
export async function validCommitment(e,j){
  if(!stamp(e,j)||!uid(e.sourceId)||!e.data)return false;
  const d=e.data;if(!commitmentFields.every(([k])=>text(d[k]))||!Object.hasOwn(commitmentTypes,d.kind)||!Object.hasOwn(costCategories,d.category)||!validDueDate(d.commitmentDate)||!validDueDate(d.asOfDate)||
    d.asOfDate<d.commitmentDate||!unsigned(d.committedCents)||!unsigned(d.remainingCents)||BigInt(d.remainingCents)>BigInt(d.committedCents)||!text(d.description)||!validBaseEvidence(d.evidence))return false;
  if(e.action==='record_commitment'){if(e.review!==null||e.status!=='pending')return false;}
  else if(e.action!=='review_commitment'||!['verify','return'].includes(e.review?.decision)||!validPin(e.review.proposed)||e.review.proposed.sha256!==e.previousSha256||
    e.review.proposed.revision!==e.revision-1||!text(e.review.reason)||e.status!==(e.review.decision==='verify'?'verified':'returned'))return false;
  return authentic(e);
}
export function validCommitmentRow(s,j,cutoff){
  if(!validPin(s)||s.jobId!==j.id||!uid(s.sourceId)||!text(s.reference)||!text(s.lineReference)||!text(s.vendorName)||!unsigned(s.committedCents)||!validDueDate(s.commitmentDate)||s.commitmentDate>cutoff)return false;
  if(s.sourceKind==='external_commitment')return s.customerId===j.customerId&&s.apiPath===commitmentPath(j)+'/'+s.sourceId+'/revisions/'+s.revision&&Object.hasOwn(costCategories,s.category)&&
    Object.hasOwn(commitmentTypes,s.kind)&&validDueDate(s.asOfDate)&&s.asOfDate<=cutoff&&unsigned(s.remainingCents)&&BigInt(s.remainingCents)<=BigInt(s.committedCents)&&s.eligibleForForecast===true;
  return s.sourceKind==='native_purchase_issue'&&s.apiPath==='/v1/jobs/'+j.id+'/wip-workpaper/native-commitments/'+s.sourceId+'/revisions/'+s.revision+'/lines/'+encodeURIComponent(s.lineKey)&&s.remainingCents===null&&s.eligibleForForecast===false;
}
export function validCommitmentGroup(g,j,cutoff){
  if(!digest(g?.key)||!Array.isArray(g.reports)||!g.reports.length||!g.reports.every(s=>validCommitmentRow(s,j,cutoff)))return false;
  if(g.status==='conflict')return g.source===null;
  return (g.status==='available'||g.status==='simulation')&&g.source&&g.reports.some(v=>same(v,g.source))&&g.source.eligibleForForecast===(g.status==='available');
}
export function validForecastAmounts(r){
  if(!r||!Object.keys(forecastAmounts).every(k=>signedCents(r[k])))return false;
  const withOverlap='overlapCents' in r||'eligibleOverlapCents' in r;
  if(withOverlap&&(!unsigned(r.overlapCents)||!unsigned(r.eligibleOverlapCents)||BigInt(r.eligibleOverlapCents)>BigInt(r.overlapCents)))return false;
  const n=k=>BigInt(r[k]);return n('toCompleteCents')===n('commitmentCents')+n('remainingEstimateCents')-BigInt(r.overlapCents??0)&&
    n('eligibleToCompleteCents')===n('eligibleCommitmentCents')+n('eligibleRemainingEstimateCents')-BigInt(r.eligibleOverlapCents??0)&&
    n('forecastCents')===n('actualCents')+n('toCompleteCents')&&n('eligibleForecastCents')===n('eligibleActualCents')+n('eligibleToCompleteCents');
}
function checkOverlapCapacity(rows,overlaps){
  for(const row of rows){
    const lines=overlaps.filter(o=>o.category===row.category),gross=lines.reduce((s,o)=>s+BigInt(o.amountCents),0n),eligible=lines.reduce((s,o)=>s+BigInt(o.eligibleAmountCents),0n);
    if(!lines.length)continue;
    const excluded=gross-eligible,commit=BigInt(row.commitmentCents),estimate=BigInt(row.remainingEstimateCents),ec=BigInt(row.eligibleCommitmentCents),ee=BigInt(row.eligibleRemainingEstimateCents);
    if(gross>commit||gross>estimate||eligible>ec||eligible>ee||excluded>commit-ec||excluded>estimate-ee)return false;
  }
  return true;
}
function overlapsVerified(e){
  if(e.overlaps===undefined)return !('overlapCents' in e.totals)&&e.categories.every(r=>!('overlapCents' in r));
  if(!Array.isArray(e.overlaps)||new Set(e.overlaps.map(o=>o.key)).size!==e.overlaps.length||!e.overlaps.every(o=>{
    const g=e.commitments.find(g=>g.key===o.key);return g&&same(o.source,g.source)&&o.sourceSha256===g.source.sha256&&o.category===g.source.category&&
      text(o.basis)&&unsigned(o.amountCents)&&o.amountCents!=='0'&&unsigned(o.eligibleAmountCents)&&BigInt(o.eligibleAmountCents)<=BigInt(o.amountCents)&&BigInt(o.amountCents)<=BigInt(g.source.remainingCents);
  })||!checkOverlapCapacity(e.categories,e.overlaps))return false;
  return e.categories.every(c=>Object.keys(overlapAmounts).every(k=>c[k]===String(e.overlaps.filter(o=>o.category===c.category).reduce((sum,o)=>sum+BigInt(o[k==='overlapCents'?'amountCents':'eligibleAmountCents']),0n))))&&
    Object.keys(overlapAmounts).every(k=>e.totals[k]===String(e.categories.reduce((sum,c)=>sum+BigInt(c[k]),0n)));
}
export async function validForecast(e,j,cutoff){
  if(!stamp(e,j)||e.cutoff!==cutoff||e.action!=='prepare_forecast'||!validPin(e.classification)||e.adjustment!==null&&!validPin(e.adjustment)||!digest(e.basisSha256)||
    !Array.isArray(e.commitments)||!e.commitments.every(g=>g.status==='available'&&validCommitmentGroup(g,j,cutoff))||!sameCategories(e.categories)||!validForecastAmounts(e.totals))return false;
  if(new Set(e.commitments.map(g=>g.key)).size!==e.commitments.length||!e.categories.every(r=>validForecastAmounts(r)&&text(r.basis)&&unsigned(r.commitmentCents)&&within(BigInt(r.eligibleCommitmentCents),BigInt(r.commitmentCents))&&
    within(BigInt(r.eligibleRemainingEstimateCents),BigInt(r.remainingEstimateCents))&&e.commitments.filter(g=>g.source.category===r.category).reduce((sum,g)=>sum+BigInt(g.source.remainingCents),0n)===BigInt(r.commitmentCents)))return false;
  return overlapsVerified(e)&&Object.keys(forecastAmounts).every(k=>e.categories.reduce((n,r)=>n+BigInt(r[k]),0n)===BigInt(e.totals[k]))&&authentic(e);
}
export async function validForecastView(r,j,cutoff){
  if(r?.jobId!==j.id||r.cutoff!==cutoff||r.financialEffect!=='none'||!Number.isSafeInteger(r.revision)||r.revision<0||(r.revision?!digest(r.sha256):r.sha256!==null)||
    typeof r.canSave!=='boolean'||typeof r.latestRestricted!=='boolean'||r.latestRestricted&&r.latest!==null||r.latest&&(!await validForecast(r.latest,j,cutoff)||r.latest.sha256!==r.sha256||r.latest.revision!==r.revision))return false;
  if(r.latestSummary&&!validForecastAmounts(r.latestSummary.totals))return false;
  return r.basis===null?!r.canSave:digest(r.basis.sha256)&&validPin(r.basis.classification)&&sameCategories(r.basis.categories)&&r.basis.categories.every(v=>signedCents(v.actualCents)&&signedCents(v.eligibleActualCents)&&unsigned(v.commitmentCents));
}
export function forecastDraft(r){
  return Object.fromEntries(categories.map(category=>{const old=r.latest?.categories.find(c=>c.category===category);
    return [category,{...Object.fromEntries(inputs.map(k=>[k,inputDollars(old?.[k])])),basis:old?.basis??''}];}));
}
export function forecastCommand(r,d,reason,overlapDraft){
  if(!r.canSave||!r.basis||r.basis.conflicts)throw Error('Resolve the forecast basis and commitment evidence before saving.');
  const entries=r.basis.categories.map(row=>{
    const category=row.category,fields=d[category],amounts=Object.fromEntries(inputs.map(k=>[k,signedDollarsToCents(fields[k].trim())]));
    if(Object.values(amounts).some(s=>s.replace('-','').length>15))throw Error('Use an amount with no more than 15 whole cents digits.');
    if(!within(BigInt(amounts.eligibleCommitmentCents),BigInt(row.commitmentCents))||!within(BigInt(amounts.eligibleRemainingEstimateCents),BigInt(amounts.remainingEstimateCents)))
      throw Error('Eligible amounts must stay within the signed gross amount for '+costCategories[category]+'.');
    return {category,...amounts,basis:forecastText(fields.basis,1000,'the forecast basis for '+costCategories[category])};
  });
  const command={action:'prepare_forecast',expectedRevision:r.revision,expectedSha256:r.sha256,basisSha256:r.basis.sha256,categories:entries,reason:r.revision?amendmentText(reason,500,'the forecast change reason'):null};
  if(overlapDraft===undefined){
    if(r.latest?.overlaps?.length)throw Error('Review each previously recorded overlap before saving the forecast.');
    return command;
  }
  if(new Set(overlapDraft.map(o=>o.key)).size!==overlapDraft.length)throw Error('Each commitment line can appear only once in the overlap review.');
  const overlaps=overlapDraft.map(o=>{
    const gross=dollarsToCents(o.amount.trim()),eligible=dollarsToCents(o.eligible.trim());
    if(!o.source.eligibleForForecast||gross==='0'||BigInt(gross)>BigInt(o.source.remainingCents)||BigInt(eligible)>BigInt(gross))throw Error('Enter a positive overlap within this commitment’s remaining amount and an eligible portion within the overlap.');
    return {key:o.key,sourceSha256:o.source.sha256,category:o.source.category,amountCents:gross,eligibleAmountCents:eligible,basis:forecastText(o.basis,1000,'the overlap basis')};
  });
  const rows=entries.map(d=>({...d,commitmentCents:r.basis.categories.find(v=>v.category===d.category).commitmentCents}));
  if(!checkOverlapCapacity(rows,overlaps))throw Error('The overlap exceeds the gross, eligible or excluded amounts shared by the commitment and estimate in its category.');
  return {...command,overlaps:overlaps.map(({category,...o})=>o)};
}
