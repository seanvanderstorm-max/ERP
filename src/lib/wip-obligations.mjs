import {digest,eventPin,same,validPin} from './collection-applications.mjs';
import {amendmentText} from './customer-amendments.mjs';
import {authenticFact,contractFactPath,validBasePin} from './wip-contract-facts.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';

export const obligationPath=job=>'/v1/jobs/'+job.id+'/wip-workpaper/obligations';
const code=v=>typeof v==='string'&&/^[A-Z0-9][A-Z0-9-]{0,39}$/.test(v);
const line=(v,max)=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=max&&!/\p{Cc}/u.test(v);
const paragraph=(v,max)=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=max&&!/\p{Cc}/u.test(v.replaceAll('\n',''));
const work=v=>v&&v.kind==='work'&&code(v.code)&&line(v.locator,200)&&paragraph(v.wording,4000);
const validFactsPin=(p,job)=>validPin(p)&&p.apiPath===contractFactPath(job)+'/revisions/'+p.revision;
function assignment(v){
  return v&&code(v.code)&&line(v.title,200)&&paragraph(v.description,1000)&&Array.isArray(v.workCodes)&&v.workCodes.length>0&&
    v.workCodes.every(code)&&new Set(v.workCodes).size===v.workCodes.length;
}
function validLists(obligations,unassigned){
  if(!Array.isArray(obligations)||obligations.length>100||!obligations.every(assignment)||new Set(obligations.map(v=>v.code)).size!==obligations.length||!Array.isArray(unassigned)||!unassigned.every(work))return false;
  const codes=[...obligations.flatMap(v=>v.workCodes),...unassigned.map(v=>v.code)];
  return codes.length<=100&&new Set(codes).size===codes.length;
}
export async function authenticObligation(e,job){
  if(!validPin(e)||e.jobId!==job.id||e.branchId!==job.branchId||e.customerId!==job.customerId||e.financialEffect!=='none'||e.action!=='assign_obligations'||
    !line(e.actor,300)||!Number.isFinite(Date.parse(e.createdAt))||!validFactsPin(e.facts,job)||!validBasePin(e.base,job)||!e.data||
    !validLists(e.data.obligations,e.data.unassigned)||(e.revision===1?e.previousSha256!==null||e.data.reason!==null||!e.data.obligations.length:!digest(e.previousSha256)||!line(e.data.reason,500)))return false;
  const {sha256,...facts}=e;return await handoffReportHash(facts)===sha256;
}
export async function validObligationView(r,job){
  if(!r||r.financialEffect!=='none'||typeof r.canSave!=='boolean'||typeof r.sourceCurrent!=='boolean'||typeof r.latestRestricted!=='boolean'||
    !Number.isSafeInteger(r.revision)||r.revision<0||(r.revision===0?r.sha256!==null:!digest(r.sha256))||r.facts!==null&&!validFactsPin(r.facts,job)||
    !Array.isArray(r.workComponents)||!r.workComponents.every(work)||new Set(r.workComponents.map(c=>c.code)).size!==r.workComponents.length||
    !validLists(r.currentObligations,r.unassigned)||r.latest!==null&&(!await authenticObligation(r.latest,job)||r.latest.revision!==r.revision||r.latest.sha256!==r.sha256)||
    r.latestRestricted&&(r.latest!==null||!r.revision)||!r.latestRestricted&&Boolean(r.latest)!==Boolean(r.revision)||r.canSave&&!r.facts)return false;
  if(r.sourceCurrent&&r.latestRestricted)return Boolean(r.facts)&&!r.canSave&&![r.workComponents,r.currentObligations,r.unassigned].some(x=>x.length);
  if(r.sourceCurrent&&(!r.latest||!r.facts||!same(r.facts,r.latest.facts)))return false;
  const assigned=r.sourceCurrent?r.latest.data.obligations:[];
  const used=new Set(assigned.flatMap(v=>v.workCodes)),parts=new Set(r.workComponents.map(w=>w.code)),missing=r.workComponents.filter(w=>!used.has(w.code));
  return [...used].every(c=>parts.has(c))&&same(assigned,r.currentObligations)&&same(missing,r.unassigned)&&(!r.sourceCurrent||same(missing,r.latest.data.unassigned));
}
export const blankObligation=n=>({code:'OBL-'+n,title:'',description:'',workCodes:[]});
export function obligationCommand(r,rows,why){
  if(!r.canSave||!r.facts)throw Error('Open the current signed contract facts before assigning promised work.');
  const assigned=rows.map(o=>({code:o.code.trim().toUpperCase(),title:amendmentText(o.title,200,'the obligation title'),description:o.description.replace(/\r\n?/g,'\n').trim(),workCodes:[...o.workCodes]}));
  const used=new Set(assigned.flatMap(v=>v.workCodes)),parts=new Set(r.workComponents.map(w=>w.code));
  if(!validLists(assigned,r.workComponents.filter(w=>!used.has(w.code)))||[...used].some(c=>!parts.has(c))||!r.revision&&!assigned.length)
    throw Error('Use unique obligation codes, a title and description, and assign each selected work clause to one obligation.');
  return {action:'assign_obligations',expectedRevision:r.revision,expectedSha256:r.sha256,factsRevision:r.facts.revision,factsSha256:r.facts.sha256,
    obligations:assigned,reason:r.revision?amendmentText(why,500,'the reason for this obligation revision'):null};
}
export async function verifyObligationSource(edition,fact,job){
  if(!await authenticFact(fact,job)||!same(eventPin(edition.facts),eventPin(fact))||!same(fact.base,edition.base))return false;
  const parts=fact.data.clauses.filter(v=>v.kind==='work'),codes=new Set(parts.map(v=>v.code)),used=new Set(edition.data.obligations.flatMap(v=>v.workCodes));
  return [...used].every(c=>codes.has(c))&&same(parts.filter(c=>!used.has(c.code)),edition.data.unassigned);
}
