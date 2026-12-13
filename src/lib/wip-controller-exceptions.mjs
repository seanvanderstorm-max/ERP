import {validDueDate} from './claim-worksheet-questions.mjs';
import {digest,eventPin,same,uid,validPin} from './collection-applications.mjs';
import {validCutoffCloseEvent,closePath} from './wip-cutoff-close.mjs';
import {validCeilingEvent} from './wip-completion-ceiling.mjs';
import {ceilingPath} from './wip-earned-work-measurement.mjs';
import {controlPath,validControlEvent} from './wip-external-control-comparison.mjs';
import {forecastPath,validForecast} from './wip-forecast.mjs';
import {basisAssessmentPath} from './wip-forecast-cost-basis.mjs';
import {lossPath,verifiedLossEvent} from './wip-loss-review.mjs';
import {signedCents} from './wip-price-bridge.mjs';
import {itemsPath,validItemEvent} from './wip-reconciling-items.mjs';
export const exceptionNames={reconciling_item:'Reconciling item',control_difference:'Control difference',forecast_loss:'Forecast loss',cost_basis:'Cost basis',completion_ceiling:'Completion ceiling',cutoff_close:'Cutoff close'};
export const workpaperQueuePath=b=>'/v1/branches/'+b+'/wip-controller-exceptions';
const edition=(p,path)=>validPin(p)&&p.apiPath===path+'/revisions/'+p.revision;
export function exceptionEvidenceType(row,job){
  const {kind,source,originCutoff:d,apiPath:path}=row;
  const itemId=source?.apiPath?.split('/').at(-3),itemPath=itemsPath(job)+'/'+itemId;
  if(kind==='reconciling_item'&&uid(itemId)&&edition(source,itemPath)&&path===itemPath)return 'item';
  if(kind==='control_difference'&&edition(source,controlPath(job,d))&&path===controlPath(job,d))return 'control';
  if(kind==='forecast_loss'&&path===lossPath(job,d)){if(edition(source,lossPath(job,d)))return 'loss';if(edition(source,forecastPath(job,d)))return 'forecast';}
  if(kind==='cost_basis'&&edition(source,forecastPath(job,d))&&path===basisAssessmentPath(job,d,source.revision))return 'forecast';
  if(kind==='completion_ceiling'&&path===ceilingPath(job,d)){if(edition(source,ceilingPath(job,d)))return 'ceiling';if(edition(source,forecastPath(job,d)))return 'forecast';}
  if(kind==='cutoff_close'&&edition(source,closePath(job,d))&&path===closePath(job,d))return 'close';
  return null;
}
export function validExceptionPage(v,filter){
  if(v?.branchId!==filter.branch||v.cutoff!==filter.cutoff||v.financialEffect!=='none'||!Array.isArray(v.items)||
    !(v.nextAfterKey===null||typeof v.nextAfterKey==='string'&&v.nextAfterKey.length>0&&v.items.length>0))return false;
  const normalized=s=>s.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
  const owner=normalized(filter.owner);let prior='';const seen=new Set();for(const row of v.items){
    if(!digest(row?.key)||seen.has(row.key)||!uid(row.jobId)||!row.jobNumber?.trim()||!row.jobName?.trim()||row.cutoff!==filter.cutoff||!validDueDate(row.originCutoff)||row.originCutoff>row.cutoff||
      !Object.hasOwn(exceptionNames,row.kind)||!['open','resolved'].includes(row.status)||!row.decision?.trim()||row.owner!==null&&!row.owner?.trim()||
      row.dueDate!==null&&!validDueDate(row.dueDate)||row.amountCents!==null&&!signedCents(row.amountCents)||!validPin(row.source)||
      filter.kind!=='all'&&row.kind!==filter.kind||filter.status!=='all'&&row.status!==filter.status||filter.unassigned&&row.owner!==null||owner&&!normalized(row.owner??'').includes(owner)||!exceptionEvidenceType(row,{id:row.jobId}))return false;
    const order=row.jobId+row.key;if(order<=prior)return false;prior=order;seen.add(row.key);
  }return true;
}
export async function verifyExceptionSource(row,job,r){
  const type=exceptionEvidenceType(row,job),e=r?.event;
  if(!type||!e||e.jobId!==job.id||!same(eventPin(e),eventPin(row.source)))return false;
  const verify={item:validItemEvent,control:validControlEvent,close:validCutoffCloseEvent,loss:verifiedLossEvent,forecast:validForecast,ceiling:validCeilingEvent}[type];
  if(!await verify(e,job,row.originCutoff))return false;
  if(type==='item')return e.itemId===row.source.apiPath.split('/').at(-3)&&e.owner===row.owner&&e.dueDate===row.dueDate&&e.status===row.status&&e.differenceCents===row.amountCents;
  if(type==='control')return e.decision==='accept'&&e.amounts.differenceCents===row.amountCents;
  return true;
}
