import {eventPin,money,same,validPin,digest} from './collection-applications.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {validAmendmentBase,amendmentText} from './customer-amendments.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
export const clauseKinds={work:'Work clauses',acceptance:'Customer acceptance clauses',price:'Price clauses'};
const clean=(v,n)=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=n&&!/\p{Cc}/u.test(v);
const para=(v,n)=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=n&&!/\p{Cc}/u.test(v.replaceAll('\n',''));
const codeShape=/^[A-Z0-9][A-Z0-9-]{0,39}$/;
const stamp=e=>validPin(e)&&clean(e.actor,300)&&Number.isFinite(Date.parse(e.createdAt))&&(e.revision===1?e.previousSha256===null:digest(e.previousSha256));
export const jobBasePath=job=>'/v1/jobs/'+job.id+'/signed-base';
export const contractFactPath=job=>'/v1/jobs/'+job.id+'/wip-workpaper/contract-facts';
export async function authenticJobBase(e,job){
  if(!stamp(e)||e.jobId!==job.id||e.customerId!==job.customerId||e.branchId!==job.branchId||e.provenance!=='observed_external_signature'||!clean(e.customerName,240)||
    ![e.contractReference,e.convertedJobReference,e.signer].every(v=>clean(v,200))||!money(e.originalAmountCents)||!validDueDate(e.signedDate))return false;
  if(e.evidenceRestricted===true){
    return same(e.evidence,{kind:'restricted'})&&['recorded','verified','returned'].includes(e.status)&&clean(e.recordedBy,300)&&
      (e.status==='recorded'?e.actor===e.recordedBy&&e.reviewNote===null:e.actor!==e.recordedBy&&clean(e.reviewNote,500));
  }
  const {sha256,evidenceRestricted,...facts}=e;
  return validAmendmentBase(e,job.id,job.customerId)&&await handoffReportHash(facts)===sha256;
}
export function validBasePin(v,job){
  return validPin(v)&&clean(v.contractReference,200)&&validDueDate(v.signedDate)&&money(v.originalAmountCents)&&v.apiPath===jobBasePath(job)+'/revisions/'+v.revision;
}
function validFactLines(d){
  if(!d||!Array.isArray(d.clauses)||!d.clauses.length||d.clauses.length>100||!Array.isArray(d.notStated)||d.notStated.length>2)return false;
  const codes=new Set(),covered=new Set(),missing=new Set();
  for(const c of d.clauses){
    if(!c||!Object.hasOwn(clauseKinds,c.kind)||!codeShape.test(c.code)||codes.has(c.code)||!clean(c.locator,200)||!para(c.wording,4000))return false;
    codes.add(c.code);covered.add(c.kind);
  }
  for(const m of d.notStated){
    if(!m||!Object.hasOwn(clauseKinds,m.kind)||covered.has(m.kind)||missing.has(m.kind)||!clean(m.reason,500))return false;
    missing.add(m.kind);
  }
  return covered.size+missing.size===Object.keys(clauseKinds).length;
}
export async function authenticFact(e,job){
  if(!stamp(e)||e.jobId!==job.id||e.branchId!==job.branchId||e.customerId!==job.customerId||e.action!=='record_clauses'||e.financialEffect!=='none'||
    !validBasePin(e.base,job)||!validFactLines(e.data)||(e.revision===1?e.data.reason!==null:!clean(e.data.reason,500)))return false;
  const {sha256,...body}=e;return await handoffReportHash(body)===sha256;
}
export function clauseDraft(previous){
  const groups={};
  for(const kind of Object.keys(clauseKinds)){
    const lines=previous?.data?.clauses.filter(c=>c.kind===kind)??[],missing=previous?.data?.notStated.find(v=>v.kind===kind);
    groups[kind]={missing:Boolean(missing),reason:missing?.reason??'',lines:lines.length?lines.map(v=>({...v})):[{kind,code:kind.toUpperCase()+'-1',locator:'',wording:''}]};
  }
  return {groups,reason:''};
}
export function prepareFacts(report,draft){
  if(!report.canSave||!report.base)throw Error('Open a verified signed contract you have permission to review.');
  const clauses=[],notStated=[];
  for(const kind of Object.keys(clauseKinds)){
    const group=draft.groups[kind];
    if(group.missing){notStated.push({kind,reason:amendmentText(group.reason,500,'the reason this clause is not stated')});continue;}
    for(const c of group.lines){
      const code=c.code.trim().toUpperCase(),locator=amendmentText(c.locator,200,'the page or section citation'),wording=c.wording.replace(/\r\n?/g,'\n').trim();
      if(!codeShape.test(code))throw Error('Use a unique clause code of 1 to 40 letters, digits or hyphens.');
      if(!para(wording,4000))throw Error('Enter the signed wording in 1 to 4,000 characters.');
      clauses.push({kind,code,locator,wording});
    }
  }
  const revision=report.latest?.revision??report.revision??0,sha256=report.latest?.sha256??report.sha256??null;
  const data={clauses,notStated,reason:revision?amendmentText(draft.reason,500,'the revision reason'):null};
  if(!validFactLines(data))throw Error('Use distinct clause codes, cite at least one clause, and account for work, acceptance and price.');
  return {action:'record_clauses',expectedRevision:revision,expectedSha256:sha256,baseRevision:report.base.revision,baseSha256:report.base.sha256,...data};
}
export function linkedFactToBase(fact,base){
  return base.status==='verified'&&same(eventPin(base),eventPin(fact.base))&&['contractReference','signedDate','originalAmountCents'].every(k=>base[k]===fact.base[k]);
}
