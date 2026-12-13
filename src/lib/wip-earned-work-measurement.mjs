import {validDueDate} from './claim-worksheet-questions.mjs';
import {digest,eventPin,same,validPin} from './collection-applications.mjs';
import {basisAssessmentPath,progressBps} from './wip-forecast-cost-basis.mjs';
import {classPath} from './wip-cost-classification.mjs';
import {adjustmentsPath} from './wip-cost-adjustments.mjs';
import {forecastText} from './wip-forecast.mjs';
import {marginHead,marginPointValid} from './wip-margin-movement.mjs';
import {policyPath} from './wip-policy.mjs';
import {signedCents} from './wip-price-bridge.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';

export const measurementPath=(job,cutoff)=>'/v1/jobs/'+job.id+'/wip-workpaper/measurements/'+cutoff;
export const ceilingPath=(job,cutoff)=>measurementPath(job,cutoff)+'/completion-ceiling';
const at=(p,path)=>validPin(p)&&p.apiPath===path+'/revisions/'+p.revision;
const authentic=async value=>{const {sha256,...data}=value;return await handoffReportHash(data)===sha256;};
export function priorCutoff(pin,job){
  const day=pin?.apiPath?.split('/').at(-3);
  return validDueDate(day)&&at(pin,measurementPath(job,day))?day:null;
}
export function rawEarned(price,actual,forecast){
  const p=BigInt(price),a=BigInt(actual),f=BigInt(forecast);
  return p<0n||a<0n||f<=0n?null:String((p*a+f/2n)/f);
}
export async function validMeasuredBasis(v,job,cutoff){
  const p=v?.position;
  if(!p||!marginPointValid(p,job,cutoff,p.price?.revision,p.forecast?.revision)||!at(v.classification,classPath(job,cutoff))||
    v.adjustment!==null&&!at(v.adjustment,adjustmentsPath(job,cutoff))||!validPin(v.policy)||v.policy.apiPath!==policyPath(job.branchId)+'/'+v.policy.policyId+'/revisions/'+v.policy.revision||
    v.basisPath!==basisAssessmentPath(job,cutoff,p.forecast.revision)||![v.eligibleActualCents,v.eligibleForecastCents,v.priorEarnedCents].every(signedCents)||
    !Array.isArray(v.exceptions)||!v.exceptions.every(x=>typeof x?.code==='string'&&typeof x.message==='string')||
    (v.prior===null?v.priorEarnedCents!=='0':!priorCutoff(v.prior,job)||priorCutoff(v.prior,job)>cutoff))return false;
  const expected=rawEarned(p.priceCents,v.eligibleActualCents,v.eligibleForecastCents);
  if(v.status==='unusable_basis'){
    if(!v.exceptions.some(x=>x.severity==='blocking')||v.rawEarnedCents!==null||v.earnedCents!==null||v.adjustmentCents!==null||
      v.rawProgressBasisPoints!==null&&v.rawProgressBasisPoints!==progressBps(v.eligibleActualCents,v.eligibleForecastCents))return false;
  }else{
    if(expected===null||v.rawEarnedCents!==expected||v.rawProgressBasisPoints!==progressBps(v.eligibleActualCents,v.eligibleForecastCents))return false;
    if(BigInt(v.eligibleActualCents)>BigInt(v.eligibleForecastCents)){
      if(v.ceiling&&(!at(v.ceiling,ceilingPath(job,cutoff))||!validDueDate(v.ceiling.decisionDate)||v.ceiling.decisionDate<cutoff||
        !['apply_contract_ceiling','revise_forecast'].includes(v.ceiling.decision)))return false;
      if(v.ceiling?.decision==='apply_contract_ceiling'){
        if(v.status!=='available'||v.earnedCents!==p.priceCents||v.adjustmentCents!==String(BigInt(p.priceCents)-BigInt(v.priorEarnedCents))||
          !v.exceptions.some(x=>x.code==='completion_ceiling_applied'))return false;
      }else if(v.status!=='ceiling_review_required'||v.earnedCents!==null||v.adjustmentCents!==null)return false;
    }else if(v.status!=='available'||v.earnedCents!==expected||v.adjustmentCents!==String(BigInt(expected)-BigInt(v.priorEarnedCents)))return false;
  }
  return authentic(v);
}
export async function validMeasurementEvent(e,job){
  if(!validPin(e)||e.jobId!==job.id||e.branchId!==job.branchId||e.customerId!==job.customerId||!validDueDate(e.cutoff)||e.financialEffect!=='none'||
    !e.actor||!Number.isFinite(Date.parse(e.createdAt))||!e.reason?.trim()||(e.revision===1?e.previousSha256!==null:!digest(e.previousSha256))||
    !await validMeasuredBasis(e.data,job,e.cutoff)||e.data.status!=='available')return false;
  if(e.action==='prepare_measurement'){if(e.target!==null||e.decision!==null)return false;}
  else if(e.action!=='review_measurement'||!at(e.target,measurementPath(job,e.cutoff))||e.target.revision>=e.revision||!['accept','return'].includes(e.decision))return false;
  return authentic(e);
}
export async function validMeasurementView(r,job,cutoff){
  if(!marginHead(r,job,cutoff)||!Array.isArray(r.items)||!['available','restricted','missing_basis','incompatible_basis'].includes(r.candidateState)||
    !['canPrepare','canReview','canAccept'].every(k=>typeof r[k]==='boolean'))return false;
  if(r.candidateState==='available'?!await validMeasuredBasis(r.candidate,job,cutoff):r.candidate!==null||r.canPrepare)return false;
  const byRevision=new Map();
  for(const e of r.items){if(!await validMeasurementEvent(e,job)||e.cutoff!==cutoff||e.revision>r.revision||byRevision.has(e.revision))return false;byRevision.set(e.revision,e);}
  for(const e of byRevision.values())if(e.target){const original=byRevision.get(e.target.revision);
    if(original&&(!same(eventPin(original),eventPin(e.target))||original.actor===e.actor||original.action!=='prepare_measurement'||original.data.sha256!==e.data.sha256))return false;}
  return (!r.pending||r.pending.action==='prepare_measurement'&&same(r.pending,byRevision.get(r.pending.revision)))&&
    (!r.accepted||r.accepted.decision==='accept'&&same(r.accepted,byRevision.get(r.accepted.revision)));
}
export function measurementCommand(r,decision,text){
  const head={expectedRevision:r.revision,expectedSha256:r.sha256,reason:forecastText(text,1000,'the measurement reason')};
  if(decision==='prepare'&&r.canPrepare&&r.candidate?.status==='available')return {action:'prepare_measurement',...head,candidateSha256:r.candidate.sha256};
  if(!r.pending||!r.canReview||!['accept','return'].includes(decision)||decision==='accept'&&!r.canAccept)throw Error('Select a current measurement available for this independent decision.');
  return {action:'review_measurement',...head,targetId:r.pending.id,targetSha256:r.pending.sha256,decision};
}
