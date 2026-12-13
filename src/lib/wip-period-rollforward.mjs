import {validDueDate} from './claim-worksheet-questions.mjs';
import {digest,same,validPin} from './collection-applications.mjs';
import {measurementPath,rawEarned} from './wip-earned-work-measurement.mjs';
import {positionPath} from './wip-contract-position.mjs';
import {forecastPath,forecastText} from './wip-forecast.mjs';
import {marginHead} from './wip-margin-movement.mjs';
import {bridgePath,signedCents} from './wip-price-bridge.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
export const rollforwardPath=(j,d)=>positionPath(j,d)+'/rollforward';
export const rollforwardEffects={priceEarnedCents:'Signed price effect on earned work',actualCostEarnedCents:'Actual cost effect on earned work',forecastEarnedCents:'Forecast effect on earned work',measurementAdjustmentCents:'Measurement adjustment',billingEffectCents:'Gross billing effect',netMovementCents:'Net position movement'};
export const rollforwardMoves={signedPriceCents:'Signed price change',eligibleActualCents:'Eligible actual cost change',eligibleForecastCents:'Eligible forecast cost change',earnedCents:'Accepted earned work change',grossBilledCents:'Gross billed change',retainedIncludedCents:'Included retainage change'};
const at=(pin,path)=>validPin(pin)&&pin.apiPath===path+'/revisions/'+pin.revision;
const authentic=async v=>{const {sha256,...body}=v;return await handoffReportHash(body)===sha256;};
function validEndpoint(v,j){
  if(!v||!validDueDate(v.cutoff)||!at(v.position,positionPath(j,v.cutoff))||!at(v.price,bridgePath(j,v.cutoff))||
    !['earnedCents','grossBilledCents','retainedIncludedCents','positionCents','signedPriceCents'].every(k=>signedCents(v[k]))||
    String(BigInt(v.earnedCents)-BigInt(v.grossBilledCents))!==v.positionCents)return false;
  if(v.method==='point_in_time_acceptance')return v.measurement===null&&v.forecast===null&&v.eligibleActualCents===null&&v.eligibleForecastCents===null;
  return v.method==='cost_to_cost'&&at(v.measurement,measurementPath(j,v.cutoff))&&at(v.forecast,forecastPath(j,v.cutoff))&&signedCents(v.eligibleActualCents)&&signedCents(v.eligibleForecastCents);
}
export async function validRollforwardBasis(v,j,cutoff){
  if(!v||v.currency!=='USD'||v.tied!==true||!validEndpoint(v.opening,j)||!validEndpoint(v.closing,j)||v.closing.cutoff!==cutoff||v.opening.cutoff>cutoff||
    !Object.keys(rollforwardEffects).every(k=>signedCents(v.effects?.[k])))return false;
  const a=v.opening,b=v.closing,e=v.effects,m=v.movements;
  if(v.kind==='opening_anchor'?!same(a,b):v.kind!=='period_movement'||a.cutoff===b.cutoff)return false;
  if(!Object.keys(rollforwardMoves).every(k=>m?.[k]===(a[k]===null||b[k]===null?null:String(BigInt(b[k])-BigInt(a[k])))))return false;
  if(a.method==='cost_to_cost'&&b.method==='cost_to_cost'){
    const calc=(p,n,d)=>rawEarned(p.signedPriceCents,n.eligibleActualCents,d.eligibleForecastCents);
    const values=[calc(a,a,a),calc(b,a,a),calc(b,b,a),calc(b,b,b)];
    if(values.some(n=>n===null)||['priceEarnedCents','actualCostEarnedCents','forecastEarnedCents'].some((k,i)=>BigInt(e[k])!==BigInt(values[i+1])-BigInt(values[i])))return false;
  }else if([e.priceEarnedCents,e.actualCostEarnedCents,e.forecastEarnedCents].some(n=>n!=='0'))return false;
  const earnedEffects=BigInt(e.priceEarnedCents)+BigInt(e.actualCostEarnedCents)+BigInt(e.forecastEarnedCents)+BigInt(e.measurementAdjustmentCents);
  return earnedEffects===BigInt(m.earnedCents)&&BigInt(e.billingEffectCents)===-BigInt(m.grossBilledCents)&&earnedEffects+BigInt(e.billingEffectCents)===BigInt(e.netMovementCents)&&
    BigInt(a.positionCents)+BigInt(e.netMovementCents)===BigInt(b.positionCents)&&await authentic(v);
}
export async function validRollforward(e,j,cutoff){
  return validPin(e)&&e.jobId===j.id&&e.branchId===j.branchId&&e.customerId===j.customerId&&e.cutoff===cutoff&&e.action==='save_rollforward'&&e.financialEffect==='none'&&
    (e.revision===1?e.previousSha256===null:digest(e.previousSha256))&&!!e.actor&&Number.isFinite(Date.parse(e.createdAt))&&!!e.reason?.trim()&&await validRollforwardBasis(e.candidate,j,cutoff)&&await authentic(e);
}
export async function validRollforwardView(r,j,cutoff){
  return marginHead(r,j,cutoff)&&typeof r.canSave==='boolean'&&typeof r.sourceCurrent==='boolean'&&(r.candidate===null?!r.canSave:await validRollforwardBasis(r.candidate,j,cutoff))&&
    (r.latest===null||await validRollforward(r.latest,j,cutoff)&&r.latest.revision===r.revision&&r.latest.sha256===r.sha256);
}
export function rollforwardCommand(r,reason){
  if(!r.canSave||!r.candidate?.tied)throw Error('Choose a current period with verified opening and closing amounts.');
  return {action:'save_rollforward',expectedRevision:r.revision,expectedSha256:r.sha256,candidateSha256:r.candidate.sha256,reason:forecastText(reason,1000,'the period rollforward reason')};
}
