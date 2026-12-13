import {amendmentText} from './customer-amendments.mjs';
import {digest,same,uid,validPin} from './collection-applications.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
import {inventoryPath,verifiedCostRow} from './wip-cost-inventory.mjs';
import {policyCategories,policyMethods,policyPath,policyTreatments} from './wip-policy.mjs';
import {signedCents} from './wip-price-bridge.mjs';
import {centsToDollars,signedDollarsToCents} from './supplement-format.mjs';
export const classPath=(job,cutoff)=>'/v1/jobs/'+job.id+'/wip-workpaper/cost-classifications/'+cutoff;
export const dispositions={eligible:'Eligible',excluded:'Excluded',awaiting_evidence:'Awaiting evidence'};
const cols={eligible:'eligibleCents',excluded:'excludedCents',awaiting_evidence:'awaitingEvidenceCents'};
const validRule=r=>r&&/^[A-Z0-9][A-Z0-9-]{0,39}$/.test(r.code)&&Object.hasOwn(policyCategories,r.category)&&Object.hasOwn(policyTreatments,r.treatment)&&typeof r.wording==='string'&&r.wording.trim();
const refers=(r,s)=>r.category==='all'||r.category===(s.category==='material'?'materials':s.category);
export function permittedDispositions(rule){
  if(!rule)return ['awaiting_evidence'];if(rule.treatment==='review_required')return Object.keys(dispositions);
  return [rule.treatment,'awaiting_evidence'];
}
function validPolicy(p,j){return validPin(p)&&uid(p.policyId)&&p.apiPath===policyPath(j.branchId)+'/'+p.policyId+'/revisions/'+p.revision&&Object.hasOwn(policyMethods,p.method);}
const validInventoryPin=(v,j,c)=>validPin(v)&&v.apiPath===inventoryPath(j,c)+'/revisions/'+v.revision;
export function classTotals(items){
  const values={sourceCents:0n,eligibleCents:0n,excludedCents:0n,awaitingEvidenceCents:0n};
  for(const row of items){
    values.sourceCents+=BigInt(row.amountCents);
    for(const part of row.portions??[row])values[cols[part.disposition]]+=BigInt(part.amountCents);
  }
  return Object.fromEntries(Object.entries(values).map(([k,n])=>[k,n.toString()]));
}
export function validClassTotals(t){return t&&['sourceCents','eligibleCents','excludedCents','awaitingEvidenceCents'].every(k=>signedCents(t[k]))&&
  BigInt(t.sourceCents)===BigInt(t.eligibleCents)+BigInt(t.excludedCents)+BigInt(t.awaitingEvidenceCents);}
function balancesPortions(parts,cents){
  if(parts.length<2||!parts.every(p=>signedCents(p.amountCents)&&p.amountCents!=='0'&&p.amountCents.startsWith('-')===cents.startsWith('-')))return false;
  return parts.reduce((sum,p)=>sum+BigInt(p.amountCents),0n)===BigInt(cents);
}
function validTreatment(v,source){
  return Object.hasOwn(dispositions,v.disposition)&&permittedDispositions(v.rule).includes(v.disposition)&&Boolean(v.reason?.trim())&&
    (v.ruleCode===null?v.rule===null:validRule(v.rule)&&v.rule.code===v.ruleCode&&refers(v.rule,source));
}
export async function verifiedClass(e,job,cutoff){
  if(!validPin(e)||e.jobId!==job.id||e.customerId!==job.customerId||e.branchId!==job.branchId||e.cutoff!==cutoff||!['split_costs','classify_costs'].includes(e.action)||e.financialEffect!=='none'||
    typeof e.actor!=='string'||!Number.isFinite(Date.parse(e.createdAt))||!validInventoryPin(e.inventory,job,cutoff)||!validPolicy(e.policy,job)||
    !Array.isArray(e.items)||(e.revision===1?e.previousSha256!==null:!digest(e.previousSha256)))return false;
  const keys=new Set();let hasMixed=false;
  for(const v of e.items){
    if(!verifiedCostRow(v.source,job,cutoff)||v.source.economicKey!==v.key||keys.has(v.key)||v.source.amountCents!==v.amountCents)return false;
    if(v.disposition==='split'){
      if(e.action!=='split_costs'||v.rule!==null||v.ruleCode!==null||v.reason!==null||!Array.isArray(v.portions)||!balancesPortions(v.portions,v.amountCents)||!v.portions.every(p=>validTreatment(p,v.source)))return false;
      hasMixed||=new Set(v.portions.map(p=>p.disposition)).size>1;
    }else if(v.portions!==undefined||!validTreatment(v,v.source))return false;
    keys.add(v.key);
  }
  if(e.action==='split_costs'&&!hasMixed)return false;
  const {sha256,...body}=e;return same(e.totals,classTotals(e.items))&&await handoffReportHash(body)===sha256;
}
export async function verifiedClassView(r,job,cutoff){
  if(r?.jobId!==job.id||r.cutoff!==cutoff||r.financialEffect!=='none'||typeof r.canSave!=='boolean'||typeof r.latestRestricted!=='boolean'||typeof r.sourceCurrent!=='boolean'||
    !Number.isSafeInteger(r.revision)||r.revision<0||(r.revision? !digest(r.sha256):r.sha256!==null)||r.latestRestricted&&r.latest!==null||
    !r.latestRestricted&&Boolean(r.latest)!==Boolean(r.revision)||r.latest!==null&&(!await verifiedClass(r.latest,job,cutoff)||r.latest.sha256!==r.sha256||r.latest.revision!==r.revision)||
    r.inventory!==null&&!validInventoryPin(r.inventory,job,cutoff)||r.policy!==null&&!validPolicy(r.policy,job)||r.canSave&&(!r.inventory||!r.policy)||
    !Array.isArray(r.rows)||!Array.isArray(r.rules)||!r.rules.every(validRule)||r.latestSummary!=null&&(!validPin(r.latestSummary)||!validClassTotals(r.latestSummary.totals)))return false;
  const seen=new Set();for(const v of r.rows){
    if(!verifiedCostRow(v.source,job,cutoff)||v.key!==v.source.economicKey||seen.has(v.key)||!Array.isArray(v.applicableRules)||
      !same([...v.applicableRules].sort(),r.rules.filter(rule=>refers(rule,v.source)).map(rule=>rule.code).sort()))return false;seen.add(v.key);
  }
  return true;
}
export function wholeDecisions(r){
  const saved=new Map((r.sourceCurrent?r.latest?.items??[]:[]).map(v=>[v.key,v]));
  return new Map(r.rows.map(v=>{const s=saved.get(v.key),sameSource=s?.source.sha256===v.source.sha256;
    if(sameSource&&s.portions)return [v.key,{ruleCode:'',disposition:'',reason:'',portions:s.portions.map(p=>({amount:(p.amountCents.startsWith('-')?'-':'')+centsToDollars(p.amountCents.replace('-','')),ruleCode:p.ruleCode??'',reason:p.reason,disposition:p.disposition}))}];
    return [v.key,{ruleCode:sameSource?s.ruleCode??'':'',disposition:sameSource?s.disposition:'',reason:sameSource?s.reason:''}];}));
}
export const newCostPortion=()=>({amount:'',ruleCode:'',disposition:'',reason:''});
export function classCommand(r,draft,reason){
  if(!r.canSave||!r.inventory||!r.policy)throw Error('Open the current selected inventory and its assigned policy.');
  const splitting=r.rows.some(v=>draft.get(v.key)?.portions);
  function treatment(v,d){const code=d?.ruleCode||null,rule=r.rules.find(p=>p.code===code);
    if(v.applicableRules.length?!v.applicableRules.includes(code):code!==null)throw Error('Choose an applicable policy rule for each selected cost with a named rule.');
    if(!permittedDispositions(rule).includes(d?.disposition))throw Error('Choose a permitted classification for every selected line.');
    return {disposition:d.disposition,ruleCode:code,reason:amendmentText(d.reason,500,'the classification reason')};
  }
  const decisions=r.rows.map(v=>{
    const d=draft.get(v.key);
    if(!splitting)return {key:v.key,...treatment(v,d)};
    if(!d.portions)return {key:v.key,portions:[{amountCents:v.source.amountCents,...treatment(v,d)}]};
    const portions=d.portions.map(p=>({amountCents:signedDollarsToCents(p.amount.trim().replace(/^\+/,'')),...treatment(v,p)}));
    if(!balancesPortions(portions,v.source.amountCents))throw Error('The portions must use the sign of the original cost and add up to its exact amount.');
    return {key:v.key,portions};
  });
  if(splitting&&!decisions.some(v=>new Set(v.portions.map(p=>p.disposition)).size>1))throw Error('Classify a mixed line in at least two different cost buckets.');
  return {action:splitting?'split_costs':'classify_costs',expectedRevision:r.revision,expectedSha256:r.sha256,inventoryRevision:r.inventory.revision,inventorySha256:r.inventory.sha256,decisions,reason:r.revision?amendmentText(reason,500,'the classification revision reason'):null};
}
