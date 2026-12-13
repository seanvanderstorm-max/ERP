import {validDueDate} from './claim-worksheet-questions.mjs';
import {digest,uid,validPin} from './collection-applications.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
import {billingsPath} from './wip-billing-reconciliation.mjs';
import {positionPath} from './wip-contract-position.mjs';
import {treatmentPath} from './wip-customer-retainage-treatment.mjs';
import {measurementPath} from './wip-earned-work-measurement.mjs';
import {controlPath} from './wip-external-control-comparison.mjs';
import {forecastPath,forecastText} from './wip-forecast.mjs';
import {marginHead} from './wip-margin-movement.mjs';
import {acceptancePath} from './wip-obligation-acceptance.mjs';
import {rollforwardPath} from './wip-period-rollforward.mjs';
import {bridgePath,signedCents} from './wip-price-bridge.mjs';
import {itemsPath} from './wip-reconciling-items.mjs';
export const closePath=(j,d)=>positionPath(j,d)+'/close';
export const closeStates={open:'Open',close_pending:'Awaiting close review',frozen:'Frozen',reopen_pending:'Awaiting reopen review',reopened:'Reopened'};
export const closeIssues={missing_position:'An accepted contract position is required.',stale_position:'Refresh the sources and independently review the updated position.',
  missing_rollforward:'Save the period rollforward for this cutoff.',stale_rollforward:'Refresh the rollforward against the current accepted positions.',
  pending_control:'Complete the independent review of the external control.',stale_control:'Update the external control for the accepted position.',
  stale_retainage:'Update the customer retainage treatment for this billing edition.',restricted:'Additional source access is required to inspect this cutoff.'};
export const closeAmounts={earnedCents:'Accepted earned work',grossBilledCents:'Gross billed',retainedIncludedCents:'Retainage included in gross',billedExcludingRetainageCents:'Billing excluding retainage',positionCents:'Earned less gross billed',
  overbilledCents:'Overbilled',underbilledCents:'Underbilled',externalControlCents:'Normalized external control',differenceCents:'Difference from external control',openDifferenceCents:'Open reconciling differences'};
const at=(p,path)=>validPin(p)&&p.apiPath===path+'/revisions/'+p.revision;
async function authentic(v){const {sha256,...data}=v;return await handoffReportHash(data)===sha256;}
export async function validCloseBasis(v,j,d){
  if(!v||v.jobId!==j.id||v.cutoff!==d||v.currency!=='USD'||!at(v.position,positionPath(j,d))||!at(v.price,bridgePath(j,d))||!at(v.billing,billingsPath(j,d))||!at(v.rollforward,rollforwardPath(j,d))||
    v.retainage!==null&&!at(v.retainage,treatmentPath(j,d))||!Array.isArray(v.acceptances)||!Array.isArray(v.openItems))return false;
  if(v.forecast===null){if(v.measurement!==null)return false;}else if(!at(v.forecast,forecastPath(j,d))||!at(v.measurement,measurementPath(j,d))||v.acceptances.length)return false;
  const a=v.figures;if(!a||!Object.keys(closeAmounts).filter(k=>!['externalControlCents','differenceCents'].includes(k)).every(k=>signedCents(a[k])))return false;
  const earned=BigInt(a.earnedCents),gross=BigInt(a.grossBilledCents),position=earned-gross;
  if(String(position)!==a.positionCents||String(gross-BigInt(a.retainedIncludedCents))!==a.billedExcludingRetainageCents||String(position<0n?-position:0n)!==a.overbilledCents||String(position>0n?position:0n)!==a.underbilledCents)return false;
  if(v.control===null){if(v.controlStatus!=='missing'||a.externalControlCents!==null||a.differenceCents!==null)return false;}
  else if(v.controlStatus!=='accepted'||!at(v.control,controlPath(j,d))||!signedCents(a.externalControlCents)||String(position-BigInt(a.externalControlCents))!==a.differenceCents)return false;
  let allocated=0n;const obligations=new Set();for(const p of v.acceptances){
    const origin=p?.apiPath?.split('/').at(-3);if(!validDueDate(origin)||origin>d||!at(p,acceptancePath(j,origin))||!p.code||obligations.has(p.code)||!signedCents(p.allocatedCents)||BigInt(p.allocatedCents)<0n)return false;
    allocated+=BigInt(p.allocatedCents);obligations.add(p.code);
  }if(v.forecast===null&&allocated!==earned)return false;
  let unresolved=0n;const ids=new Set();for(const p of v.openItems){
    if(!uid(p?.itemId)||ids.has(p.itemId)||!validDueDate(p.originCutoff)||p.originCutoff>d||!at(p,itemsPath(j)+'/'+p.itemId)||!signedCents(p.differenceCents))return false;
    ids.add(p.itemId);unresolved+=BigInt(p.differenceCents);
  }return String(unresolved)===a.openDifferenceCents&&await authentic(v);
}
export async function validCutoffCloseEvent(e,j,d){
  if(!validPin(e)||e.jobId!==j.id||e.customerId!==j.customerId||e.branchId!==j.branchId||e.cutoff!==d||e.financialEffect!=='none'||!e.reason?.trim()||!e.actor||!Number.isFinite(Date.parse(e.createdAt))||
    (e.revision===1?e.previousSha256!==null:!digest(e.previousSha256))||!['prepare_close','review_close','request_reopen','review_reopen'].includes(e.action))return false;
  const past=p=>at(p,closePath(j,d))&&p.revision<e.revision;
  if((e.action==='prepare_close'?e.target!==null:!past(e.target))||(e.action.startsWith('review_')?!['accept','return'].includes(e.decision):e.decision!==null)||
    e.priorClose!=null&&!past(e.priorClose)||e.reopen!=null&&!past(e.reopen))return false;
  return await validCloseBasis(e.candidate,j,d)&&await authentic(e);
}
export async function validCloseView(v,j,d){
  if(!marginHead(v,j,d)||!Object.hasOwn(closeStates,v.status)||!['canPrepare','canReview','canAccept','canRequestReopen'].every(k=>typeof v[k]==='boolean')||
    (v.state==='available'?!await validCloseBasis(v.candidate,j,d):!Object.hasOwn(closeIssues,v.state)||v.candidate!==null||v.canPrepare))return false;
  for(const e of [v.latest,v.frozen,v.pending])if(e&&(!await validCutoffCloseEvent(e,j,d)||e.revision>v.revision))return false;
  return (!v.latest||v.latest.revision===v.revision&&v.latest.sha256===v.sha256)&&(!v.frozen||v.frozen.action==='review_close'&&v.frozen.decision==='accept')&&(!v.pending||['prepare_close','request_reopen'].includes(v.pending.action));
}
export function closeCommand(v,action,decision,reason){
  const head={action,expectedRevision:v.revision,expectedSha256:v.sha256,reason:forecastText(reason,1000,'the cutoff decision or correction reason')};
  if(action==='prepare_close'&&v.canPrepare&&v.candidate)return {...head,candidateSha256:v.candidate.sha256};
  if(action==='request_reopen'&&v.canRequestReopen&&v.frozen)return {...head,targetId:v.frozen.id,targetSha256:v.frozen.sha256};
  if(!v.canReview||!v.pending||action!==(v.pending.action==='request_reopen'?'review_reopen':'review_close')||!['accept','return'].includes(decision)||decision==='accept'&&!v.canAccept)throw Error('Choose an available independent close or reopening decision.');
  return {...head,targetId:v.pending.id,targetSha256:v.pending.sha256,decision};
}
