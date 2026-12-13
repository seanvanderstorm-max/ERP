import {eventPin,same,validPin} from './collection-applications.mjs';
import {signedCents} from './wip-price-bridge.mjs';
import {costCategories,verifiedCostRow} from './wip-cost-inventory.mjs';
import {forecastPath,validCommitmentGroup} from './wip-forecast.mjs';
import {classPath} from './wip-cost-classification.mjs';
import {adjustmentsPath} from './wip-cost-adjustments.mjs';
import {policyMethods,policyPath} from './wip-policy.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';

export const basisIssues={zero_eligible_forecast:'Zero eligible forecast',negative_eligible_forecast:'Negative eligible forecast',negative_eligible_actual:'Negative eligible actual cost',method_not_cost_to_cost:'Policy requires another measurement method',zero_gross_forecast:'Zero gross forecast',negative_gross_forecast:'Negative gross forecast'};
export const basisAssessmentPath=(j,d,revision)=>forecastPath(j,d)+'/revisions/'+revision+'/cost-basis';
export function progressBps(actual,denominator){
  const a=BigInt(actual),d=BigInt(denominator);return a<0n||d<=0n?null:String((a*10000n+d/2n)/d);
}
export function displayBasisPoints(n){
  if(n===null)return 'Unavailable';const b=BigInt(n);return String(b/100n)+'.'+String(b%100n).padStart(2,'0')+'%';
}
export async function verifiedCostBasis(out,job,cutoff,forecast){
  if(out?.financialEffect!=='none')return false;if(out.restricted)return out.assessment===null;
  const a=out.assessment,expectedPath=(pin,p)=>validPin(pin)&&pin.apiPath===p+'/revisions/'+pin.revision;
  if(!a||a.format!=='roofus-wip-cost-basis-v1'||a.jobId!==job.id||a.cutoff!==cutoff||!expectedPath(a.forecast,forecastPath(job,cutoff))||!same(eventPin(a.forecast),eventPin(forecast))||
    !expectedPath(a.classification,classPath(job,cutoff))||!same(eventPin(a.classification),eventPin(forecast.classification))||
    (a.adjustment===null?forecast.adjustment!==null:!expectedPath(a.adjustment,adjustmentsPath(job,cutoff))||!forecast.adjustment||!same(eventPin(a.adjustment),eventPin(forecast.adjustment)))||
    !validPin(a.policy)||a.policy.apiPath!==policyPath(job.branchId)+'/'+a.policy.policyId+'/revisions/'+a.policy.revision||!Object.hasOwn(policyMethods,a.method)||
    !['grossActualCents','grossForecastCents','eligibleActualCents','eligibleForecastCents'].every(k=>signedCents(a[k]))||a.grossActualCents!==forecast.totals.actualCents||a.grossForecastCents!==forecast.totals.forecastCents||
    a.eligibleActualCents!==forecast.totals.eligibleActualCents||a.eligibleForecastCents!==forecast.totals.eligibleForecastCents||!Array.isArray(a.exceptions)||!Array.isArray(a.categories))return false;
  const codes=new Map(),gross=BigInt(a.grossForecastCents),eligible=BigInt(a.eligibleForecastCents);
  if(eligible<=0n)codes.set(eligible===0n?'zero_eligible_forecast':'negative_eligible_forecast','blocking');
  if(BigInt(a.eligibleActualCents)<0n)codes.set('negative_eligible_actual','blocking');
  if(a.method!=='cost_to_cost')codes.set('method_not_cost_to_cost','blocking');
  if(gross<=0n)codes.set(gross===0n?'zero_gross_forecast':'negative_gross_forecast','review');
  const amounts={zero_eligible_forecast:a.eligibleForecastCents,negative_eligible_forecast:a.eligibleForecastCents,negative_eligible_actual:a.eligibleActualCents,method_not_cost_to_cost:null,
    zero_gross_forecast:a.grossForecastCents,negative_gross_forecast:a.grossForecastCents};
  if(a.exceptions.length!==codes.size||!a.exceptions.every(e=>codes.get(e.code)===e.severity&&typeof e.message==='string'&&e.amountCents===amounts[e.code])||
    new Set(a.exceptions.map(e=>e.code)).size!==codes.size||a.canMeasure!==!a.exceptions.some(e=>e.severity==='blocking')||
    a.progressBasisPoints!==(a.canMeasure?progressBps(a.eligibleActualCents,a.eligibleForecastCents):null))return false;
  if(a.categories.length!==Object.keys(costCategories).length||!forecast.categories.every(c=>{
    const row=a.categories.find(v=>v.category===c.category);
    return row&&Object.keys(c).every(k=>same(row[k],c[k]))&&Array.isArray(row.actualSources)&&row.actualSources.every(i=>verifiedCostRow(i.source,job,cutoff)&&i.amountCents===i.source.amountCents)&&
      Array.isArray(row.commitments)&&row.commitments.every(g=>validCommitmentGroup(g,job,cutoff)&&g.source.category===c.category)&&
      same(row.commitments,forecast.commitments.filter(g=>g.source.category===c.category))&&same(row.overlaps,(forecast.overlaps??[]).filter(o=>o.category===c.category))&&
      Array.isArray(row.adjustments)&&row.adjustments.every(p=>expectedPath(p,adjustmentsPath(job,cutoff)));
  }))return false;
  const {sha256,...data}=a;return await handoffReportHash(data)===sha256;
}
