import {validDueDate} from './claim-worksheet-questions.mjs';
import {amendmentText,signatureEvidence,validBaseEvidence} from './customer-amendments.mjs';
import {digest,same,uid,validPin} from './collection-applications.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
import {centsToDollars,signedDollarsToCents} from './supplement-format.mjs';
import {signedCents} from './wip-price-bridge.mjs';
import {policyCategories} from './wip-policy.mjs';

export const costKinds={invoice:'Invoice',credit:'Credit',expense:'Expense'};
export const costCategories=Object.fromEntries(Object.entries(policyCategories).filter(([k])=>k!=='all'));
export const costCategoryName=k=>costCategories[k==='material'?'materials':k];
export const costTextFields=[['sourceSystem','Accounting system',100],['accountReference','Accounting account reference',160],['vendorName','Cost vendor',200],['reference','Invoice or credit reference',160],['lineReference','Cost line reference',100]];
export const costSourcePath=j=>'/v1/jobs/'+j.id+'/wip-workpaper/cost-sources';
export const inventoryPath=(j,cut)=>'/v1/jobs/'+j.id+'/wip-workpaper/cost-inventories/'+cut;
const text=v=>typeof v==='string'&&Boolean(v.trim());
const stamp=(v,job)=>validPin(v)&&v.jobId===job.id&&v.branchId===job.branchId&&v.customerId===job.customerId&&v.financialEffect==='none'&&text(v.actor)&&Number.isFinite(Date.parse(v.createdAt))&&
  (v.revision===1?v.previousSha256===null:digest(v.previousSha256));
async function isAuthentic(v){const {sha256,...fields}=v;return await handoffReportHash(fields)===sha256;}
const paragraph=(v,n,label)=>{const s=v.trim().replace(/\r\n?/g,'\n');if(!s||s.length>n||/\p{Cc}/u.test(s.replaceAll('\n','')))throw Error('Enter '+label+' in up to '+n+' characters.');return s;};
export function costDraft(e){
  const d=e?.data,amount=d?.amountCents;return {...Object.fromEntries(costTextFields.map(([k])=>[k,d?.[k]??''])),serviceDate:d?.serviceDate??'',accountingDate:d?.accountingDate??'',
    evidenceKind:d?.evidenceKind??'invoice',category:d?.category??'',amount:amount?(amount.startsWith('-')?'-':'')+centsToDollars(amount.replace('-','')):'',
    description:d?.description??'',evidence:{kind:'external_reference',reference:'',sha256:''},reason:''};
}
export function costCommand(e,d,today){
  const accountingDate=d.accountingDate,serviceDate=d.serviceDate||null,amountCents=signedDollarsToCents(d.amount.trim().replace(/^\+/,'')),evidenceKind=d.evidenceKind,category=d.category;
  if(!validDueDate(accountingDate)||accountingDate>today||serviceDate!==null&&(!validDueDate(serviceDate)||serviceDate>today))throw Error('Choose actual source dates through today; leave the service date blank if unknown.');
  if(!Object.hasOwn(costKinds,evidenceKind)||!Object.hasOwn(costCategories,category)||amountCents==='0'||amountCents.replace('-','').length>15||evidenceKind==='credit'&&BigInt(amountCents)>=0n)throw Error('Choose the cost type, category and signed nonzero amount. Credits must be negative.');
  return {action:'record_cost',expectedRevision:e?.revision??0,expectedSha256:e?.sha256??null,...Object.fromEntries(costTextFields.map(([k,l,n])=>[k,amendmentText(d[k],n,l.toLowerCase())])),
    category,evidenceKind,accountingDate,serviceDate,amountCents,description:paragraph(d.description,1000,'the cost source description'),evidence:signatureEvidence(d.evidence),
    reason:e?amendmentText(d.reason,500,'the cost source revision reason'):null};
}
export const reviewCost=(e,decision,reason)=>({action:'review_cost',expectedRevision:e.revision,expectedSha256:e.sha256,decision,reason:paragraph(reason,1000,'the cost source review reason')});
export async function actualCost(e,job){
  if(!stamp(e,job)||!uid(e.sourceId)||!e.data)return false;
  const d=e.data;if(!costTextFields.every(([k])=>text(d[k]))||!Object.hasOwn(costCategories,d.category)||!Object.hasOwn(costKinds,d.evidenceKind)||!signedCents(d.amountCents)||d.amountCents==='0'||
    d.evidenceKind==='credit'&&BigInt(d.amountCents)>=0n||!validDueDate(d.accountingDate)||d.serviceDate!==null&&!validDueDate(d.serviceDate)||!validBaseEvidence(d.evidence)||!text(d.description))return false;
  if(e.action==='record_cost'){if(e.status!=='pending'||e.review!==null)return false;}
  else if(e.action!=='review_cost'||!e.review||!['verify','return'].includes(e.review.decision)||!text(e.review.reason)||!validPin(e.review.proposed)||
    e.review.proposed.sha256!==e.previousSha256||e.review.proposed.revision!==e.revision-1||e.status!==(e.review.decision==='verify'?'verified':'returned'))return false;
  return isAuthentic(e);
}
export const costLabel=s=>s.reference+' · '+s.lineReference;
export function verifiedCostRow(s,j,cutoff){
  if(!validPin(s)||!uid(s.sourceId)||s.jobId!==j.id||s.customerId!==j.customerId||!digest(s.economicKey)||!signedCents(s.amountCents)||
    !['vendorName','reference','lineReference','bookStatus'].every(k=>text(s[k]))||!Object.hasOwn(costKinds,s.evidenceKind)||!costCategoryName(s.category)||
    !validDueDate(s.accountingDate)||cutoff&&s.accountingDate>cutoff||s.serviceDate!==null&&!validDueDate(s.serviceDate))return false;
  if(s.sourceKind==='external_cost')return s.apiPath===costSourcePath(j)+'/'+s.sourceId+'/revisions/'+s.revision;
  return s.sourceKind==='native_cost'&&text(s.lineKey)&&s.apiPath==='/v1/jobs/'+j.id+'/wip-workpaper/native-cost-sources/'+s.sourceId+'/revisions/'+s.revision+'/lines/'+encodeURIComponent(s.lineKey);
}
export function verifiedGroup(g,job,cutoff){
  if(!g||!digest(g.key)||!Array.isArray(g.reports)||!g.reports.length||!g.reports.every(s=>verifiedCostRow(s,job,cutoff)&&s.economicKey===g.key))return false;
  if(g.status==='conflict')return g.source===null&&text(g.reason);
  return g.status==='available'&&g.source&&g.reports.some(s=>same(g.source,s));
}
export function candidatePage(r,job,cutoff,after){
  if(r?.financialEffect!=='none'||!r.scope||!['native','external'].every(k=>['available','restricted'].includes(r.scope[k]))||!Array.isArray(r.items)||r.items.length>25)return false;
  let last=after;for(const g of r.items){if(!verifiedGroup(g,job,cutoff)||last&&g.key<=last)return false;last=g.key;}
  return r.nextAfterKey===null||!!r.items.length&&r.nextAfterKey===last;
}
export async function actualInventory(e,job,cutoff){
  if(!stamp(e,job)||e.action!=='select_costs'||e.cutoff!==cutoff||!validPin(e.assignment)||!Array.isArray(e.items)||!signedCents(e.totalCents))return false;
  const keys=new Set();let cents=0n;
  for(const g of e.items){if(!verifiedGroup(g,job,cutoff)||g.status!=='available'||keys.has(g.key))return false;keys.add(g.key);cents+=BigInt(g.source.amountCents);}
  return cents.toString()===e.totalCents&&await isAuthentic(e);
}
export function selectionCommand(r,selected,reason){
  if(!r.canSave||!validPin(r.assignment))throw Error('Select a visible assigned policy for this cutoff.');
  const entries=[...selected.values()];if(entries.some(g=>g.status!=='available'||!g.source))throw Error('Resolve the disputed source before selecting it.');
  const selections=entries.sort((a,b)=>a.key.localeCompare(b.key)).map(g=>({key:g.key,sourceSha256:g.source.sha256}));
  return {action:'select_costs',expectedRevision:r.revision,expectedSha256:r.sha256,assignmentRevision:r.assignment.revision,assignmentSha256:r.assignment.sha256,selections,
    reason:r.revision?amendmentText(reason,500,'the cost inventory revision reason'):null};
}
