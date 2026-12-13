import {validDueDate} from './claim-worksheet-questions.mjs';
import {digest,validPin} from './collection-applications.mjs';
import {billingsPath} from './wip-billing-reconciliation.mjs';
import {measurementPath} from './wip-earned-work-measurement.mjs';
import {forecastPath,forecastText} from './wip-forecast.mjs';
import {acceptancePath} from './wip-obligation-acceptance.mjs';
import {assignmentsPath} from './wip-policy-assignment.mjs';
import {bridgePath,signedCents} from './wip-price-bridge.mjs';
import {marginHead} from './wip-margin-movement.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
export const positionPath=(j,day)=>'/v1/jobs/'+j.id+'/wip-workpaper/positions/'+day;
const at=(p,path)=>validPin(p)&&p.apiPath===path+'/revisions/'+p.revision;
const authentic=async v=>{const {sha256,...body}=v;return await handoffReportHash(body)===sha256;};
export const positionStates={missing_billing:'Save a current gross billing reconciliation for this cutoff.',missing_earned:'An accepted earned measurement or an applicable approved customer acceptance basis is required.',
  incompatible_basis:'Review the cutoff assignment and the saved price, measurement and billing editions.',restricted:'Additional source access is required to verify this position.',
  unpriced_acceptance:'Identify and independently verify the signed price allocation for each accepted obligation.'};
export async function validPositionBasis(v,job,day){
  const e=v?.earned,a=v?.amounts;if(!e||!a||v.cutoff!==day||v.currency!=='USD'||!at(v.billing,billingsPath(job,day))||!at(e.assignment,assignmentsPath(job)+'/'+day)||
    !at(e.price,bridgePath(job,day))||!['earnedCents','grossBilledCents','retainedIncludedCents','positionCents','overbilledCents','underbilledCents'].every(k=>signedCents(a[k]))||
    e.earnedCents!==a.earnedCents||!Array.isArray(e.acceptances))return false;
  if(v.method==='cost_to_cost'){if(!at(e.measurement,measurementPath(job,day))||!at(e.forecast,forecastPath(job,day))||e.acceptances.length)return false;}
  else if(v.method==='point_in_time_acceptance'){
    if(e.measurement!==null||e.forecast!==null||!Number.isSafeInteger(e.acceptanceThroughRevision)||e.acceptanceThroughRevision<0)return false;
    const seen=new Set();let earned=0n;for(const p of e.acceptances){
      const origin=p?.apiPath?.split('/').at(-3);if(!validDueDate(origin)||origin>day||!at(p,acceptancePath(job,origin))||!p.code||seen.has(p.code)||!signedCents(p.allocatedCents)||BigInt(p.allocatedCents)<0n||p.revision>e.acceptanceThroughRevision)return false;
      seen.add(p.code);earned+=BigInt(p.allocatedCents);
    }if(String(earned)!==a.earnedCents)return false;
  }else return false;
  const position=BigInt(a.earnedCents)-BigInt(a.grossBilledCents);
  return a.positionCents===String(position)&&a.overbilledCents===String(position<0n?-position:0n)&&a.underbilledCents===String(position>0n?position:0n)&&await authentic(v);
}
export async function validPositionEvent(e,j,day){
  if(!validPin(e)||e.jobId!==j.id||e.branchId!==j.branchId||e.customerId!==j.customerId||e.cutoff!==day||e.financialEffect!=='none'||!e.reason?.trim()||!e.actor||!Number.isFinite(Date.parse(e.createdAt))||
    (e.revision===1?e.previousSha256!==null:!digest(e.previousSha256))||!await validPositionBasis(e.candidate,j,day))return false;
  if(e.action==='prepare_position'){if(e.target!==null||e.decision!==null)return false;}
  else if(e.action!=='review_position'||!['accept','return'].includes(e.decision)||!at(e.target,positionPath(j,day))||e.target.revision>=e.revision)return false;
  return authentic(e);
}
export async function validPositionView(r,j,day){
  if(!marginHead(r,j,day)||!['canPrepare','canReview','canAccept'].every(k=>typeof r[k]==='boolean')||
    (r.state==='available'?!await validPositionBasis(r.candidate,j,day):!Object.hasOwn(positionStates,r.state)||r.candidate!==null||r.canPrepare))return false;
  for(const e of [r.latest,r.pending,r.accepted])if(e&&(!await validPositionEvent(e,j,day)||e.revision>r.revision))return false;
  return (!r.pending||r.pending.action==='prepare_position')&&(!r.accepted||r.accepted.decision==='accept')&&(!r.latest||r.latest.revision===r.revision&&r.latest.sha256===r.sha256);
}
export function positionCommand(r,decision,d){
  const head={expectedRevision:r.revision,expectedSha256:r.sha256,reason:forecastText(d,1000,'the contract position review basis')};
  if(decision==='prepare'&&r.canPrepare&&r.candidate)return {action:'prepare_position',...head,candidateSha256:r.candidate.sha256};
  if(!r.pending||!r.canReview||!['accept','return'].includes(decision)||decision==='accept'&&!r.canAccept)throw Error('Select a contract position eligible for an independent decision.');
  return {action:'review_position',...head,targetId:r.pending.id,targetSha256:r.pending.sha256,decision};
}
