import {amendmentText} from './customer-amendments.mjs';
import {digest,same,uid,validPin} from './collection-applications.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
export const policyMethods={cost_to_cost:'Cost to cost',point_in_time_acceptance:'Point in time at customer acceptance'};
export const policyCategories={labor:'Labor',materials:'Materials',subcontract:'Subcontract',equipment:'Equipment',overhead:'Overhead',other:'Other',all:'All cost categories'};
export const policyTreatments={eligible:'Eligible',excluded:'Excluded',review_required:'Review required'};
export const policyPath=branch=>'/v1/branches/'+branch+'/wip-policies';
export const canReadPolicies=ctx=>ctx.branchIds.length>0&&['jobs:read','finance:read'].every(g=>ctx.grants.includes(g));
const clean=(v,n)=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=n&&!/\p{Cc}/u.test(v);
const text=(v,max)=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=max&&!/\p{Cc}/u.test(v.replaceAll('\n',''));
const code=v=>typeof v==='string'&&/^[A-Z0-9][A-Z0-9-]{0,39}$/.test(v);
function validRules(v){return Array.isArray(v)&&v.length>0&&v.length<=100&&new Set(v.map(r=>r?.code)).size===v.length&&v.every(r=>r&&code(r.code)&&
  Object.hasOwn(policyCategories,r.category)&&Object.hasOwn(policyTreatments,r.treatment)&&text(r.wording,1000));}
export async function authenticPolicy(e,branch,policyId){
  const d=e?.data;
  if(!validPin(e)||!uid(e.policyId)||e.branchId!==branch||policyId&&e.policyId!==policyId||e.financialEffect!=='none'||e.action!=='prepare_policy'||e.status!=='proposed'||
    !clean(e.actor,300)||!Number.isFinite(Date.parse(e.createdAt))||!d||!clean(d.name,160)||!Object.hasOwn(policyMethods,d.method)||!validDueDate(d.effectiveDate)||
    !validDueDate(d.reviewDate)||d.reviewDate<d.effectiveDate||!validRules(d.rules)||!clean(d.sourceReference,200)||
    (e.revision===1?e.previousSha256!==null||d.reason!==null:!digest(e.previousSha256)||!clean(d.reason,500)))return false;
  const {sha256,...facts}=e;return await handoffReportHash(facts)===sha256;
}
export async function verifyPolicyPage(r,branch,after,limit){
  if(r?.financialEffect!=='none'||typeof r.canCreate!=='boolean'||!Array.isArray(r.items)||r.items.length>limit)return false;
  let prior=after;
  for(const e of r.items){if(!await authenticPolicy(e,branch)||prior&&e.policyId<=prior)return false;prior=e.policyId;}
  return r.nextAfterId===null||r.items.length>0&&r.nextAfterId===prior;
}
export const blankRule=n=>({code:'RULE-'+n,category:'',treatment:'',wording:''});
export function policyDraft(e){const d=e?.data;
  return d?{...d,rules:d.rules.map(r=>({...r})),reason:''}:{name:'',method:'',effectiveDate:'',reviewDate:'',sourceReference:'',rules:[blankRule(1)],reason:''};}
export function policyCommand(d,latest){
  const rules=d.rules.map(r=>({...r,code:r.code.trim().toUpperCase(),wording:r.wording.replace(/\r\n?/g,'\n').trim()}));
  if(!Object.hasOwn(policyMethods,d.method))throw Error('Select the proposed recognition method.');
  if(!validDueDate(d.effectiveDate)||!validDueDate(d.reviewDate)||d.reviewDate<d.effectiveDate)throw Error('Use a valid effective date and a review date on or after it.');
  if(!validRules(rules))throw Error('Enter 1 to 100 distinct cost rules with a code, cost category, treatment and source wording.');
  return {action:'prepare_policy',expectedRevision:latest?.revision??0,expectedSha256:latest?.sha256??null,name:amendmentText(d.name,160,'the policy name'),method:d.method,
    effectiveDate:d.effectiveDate,reviewDate:d.reviewDate,rules,sourceReference:amendmentText(d.sourceReference,200,'the policy source'),reason:latest?amendmentText(d.reason,500,'the revision reason'):null};
}
export function comparePolicyData(earlier,later){
  if(earlier.policyId!==later.policyId||earlier.branchId!==later.branchId||earlier.revision>=later.revision)throw Error('Choose two editions of the same branch policy in chronological order.');
  const a=earlier.data,b=later.data,fields=['name','method','effectiveDate','reviewDate','sourceReference'],left=new Map(a.rules.map(r=>[r.code,r])),right=new Map(b.rules.map(r=>[r.code,r]));
  const rules=[];for(const k of new Set([...left.keys(),...right.keys()])){
    const before=left.get(k)??null,after=right.get(k)??null;if(!same(before,after))rules.push({code:k,before,after});
  }
  const commonA=a.rules.filter(r=>right.has(r.code)).map(r=>r.code),commonB=b.rules.filter(r=>left.has(r.code)).map(r=>r.code);
  return {fields:fields.filter(k=>a[k]!==b[k]).map(k=>({field:k,before:a[k],after:b[k]})),rules,orderChanged:!same(commonA,commonB)};
}
