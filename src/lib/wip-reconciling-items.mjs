import {validDueDate} from './claim-worksheet-questions.mjs';
import {digest,uid,validPin} from './collection-applications.mjs';
import {amendmentText,signatureEvidence,validBaseEvidence} from './customer-amendments.mjs';
import {controlPath} from './wip-external-control-comparison.mjs';
import {forecastText} from './wip-forecast.mjs';
import {signedCents} from './wip-price-bridge.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
export const itemsPath=j=>'/v1/jobs/'+j.id+'/wip-workpaper/reconciling-items';
export const itemDispositions={reconciled:'Reconciled',accepted_difference:'Difference accepted',superseded:'Superseded'};
const controlPin=(p,j,day)=>validPin(p)&&p.cutoff===day&&p.apiPath===controlPath(j,day)+'/revisions/'+p.revision;
function validItemFacts(v,j){
  if(!uid(v?.itemId)||!validDueDate(v.originCutoff)||!validDueDate(v.date)||v.date<v.originCutoff||!validDueDate(v.dueDate)||!v.owner?.trim()||!v.evidenceRequest?.trim()||
    !controlPin(v.control,j,v.originCutoff)||!signedCents(v.differenceCents)||v.differenceCents==='0')return false;
  if(v.status==='open')return v.disposition===null;
  const d=v.disposition;return v.status==='resolved'&&d&&Object.hasOwn(itemDispositions,d.kind)&&validDueDate(d.date)&&d.date===v.date&&!!d.reason?.trim()&&validBaseEvidence(d.evidence);
}
export async function validItemEvent(e,j){
  if(!validPin(e)||e.jobId!==j.id||e.branchId!==j.branchId||e.customerId!==j.customerId||!e.reason?.trim()||!e.actor||!Number.isFinite(Date.parse(e.createdAt))||e.financialEffect!=='none'||
    (e.revision===1?e.previousSha256!==null:!digest(e.previousSha256))||!validItemFacts(e,j)||!['open_reconciling_item','assign_reconciling_item','resolve_reconciling_item'].includes(e.action)||
    (e.action==='resolve_reconciling_item')!==(e.status==='resolved')||(e.action==='open_reconciling_item')!==(e.revision===1))return false;
  const {sha256,...body}=e;return await handoffReportHash(body)===sha256;
}
export function validItemSummary(v,j){
  return validItemFacts(v,j)&&validPin(v.event)&&v.event.apiPath===itemsPath(j)+'/'+v.itemId+'/revisions/'+v.event.revision;
}
export function validItemPage(v,j,day,status,after){
  if(v?.jobId!==j.id||v.cutoff!==day||v.financialEffect!=='none'||!Array.isArray(v.items)||typeof v.canOpen!=='boolean'||
    (v.control===null?v.differenceCents!==null||v.canOpen:!controlPin(v.control,j,day)||!signedCents(v.differenceCents)))return false;
  let last=after;for(const row of v.items){if(!validItemSummary(row,j)||row.date>day||status!=='all'&&row.status!==status||last&&row.itemId<=last)return false;last=row.itemId;}
  return v.nextAfterId===null||v.items.length>0&&v.nextAfterId===last;
}
export function itemCommand(mode,view,d,today){
  const opening=mode==='open',i=view.item,origin=opening?view.cutoff:i.originCutoff;
  if(!validDueDate(d.date)||d.date<(opening?origin:i.date)||d.date>today)throw Error('Use an actual item date through today, on or after its previous effective date.');
  const head={expectedRevision:opening?0:view.latest.revision,expectedSha256:opening?null:view.latest.sha256,date:d.date,reason:forecastText(d.reason,1000,'the reason for this item action')};
  if(mode==='resolve'){
    if(!view.canResolve||!Object.hasOwn(itemDispositions,d.kind))throw Error('Choose an open item and its sourced disposition.');
    return {action:'resolve_reconciling_item',...head,kind:d.kind,evidence:signatureEvidence(d.evidence)};
  }
  if((opening?!view.canOpen||!view.control||view.differenceCents==='0':mode!=='assign'||!view.canAssign)||!validDueDate(d.dueDate))throw Error('Choose an available control difference, an accountable owner and its actual due date.');
  const assignment={owner:amendmentText(d.owner,160,'the accountable owner'),dueDate:d.dueDate,evidenceRequest:forecastText(d.request,1000,'the requested evidence')};
  return opening?{action:'open_reconciling_item',...head,...assignment,cutoff:origin,controlRevision:view.control.revision,controlSha256:view.control.sha256}:{action:'assign_reconciling_item',...head,...assignment};
}
