import {costCategories} from './wip-cost-inventory.mjs';
import {forecastAmounts,forecastPath,validForecastAmounts} from './wip-forecast.mjs';
import {signedCents} from './wip-price-bridge.mjs';
import {eventPin,same,validPin} from './collection-applications.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';

export const forecastEffects={actualCents:'Actual cost effect',commitmentCents:'Commitment effect',estimateCents:'Estimate effect',overlapCents:'Overlap effect'};
const fromField={actualCents:['actualCents','eligibleActualCents'],commitmentCents:['commitmentCents','eligibleCommitmentCents'],estimateCents:['remainingEstimateCents','eligibleRemainingEstimateCents'],overlapCents:['overlapCents','eligibleOverlapCents']};
const delta=(a,b)=>BigInt(b??'0')-BigInt(a??'0');
function matchesEffects(changes,from,to,eligible){
  return changes&&Object.entries(fromField).every(([key,pair])=>{const field=pair[eligible?1:0],d=delta(from[field],to[field]);return changes[key]===String(key==='overlapCents'?-d:d);});
}
function ties(line,from,to){
  return validForecastAmounts(from)&&validForecastAmounts(to)&&matchesEffects(line.effects,from,to,false)&&matchesEffects(line.eligibleEffects,from,to,true)&&
    signedCents(line.forecastChangeCents)&&line.forecastChangeCents===String(delta(from.forecastCents,to.forecastCents))&&
    signedCents(line.eligibleForecastChangeCents)&&line.eligibleForecastChangeCents===String(delta(from.eligibleForecastCents,to.eligibleForecastCents));
}
export function forecastRange(from,to,max){
  const a=Number(from),b=Number(to);if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<1||a>=b||b>max)throw Error('Choose two saved forecast editions, with the earlier edition first.');
  return {from:a,to:b};
}
export async function verifiedForecastComparison(out,job,cutoff,range){
  if(out?.financialEffect!=='none')return false;
  if(out.restricted)return out.comparison===null;
  const c=out.comparison,path=forecastPath(job,cutoff)+'/revisions/',pin=p=>validPin(p)&&p.apiPath===path+p.revision;
  if(!c||c.format!=='roofus-wip-forecast-revision-comparison-v1'||c.jobId!==job.id||c.cutoff!==cutoff||!pin(c.from)||!pin(c.to)||c.from.revision!==range.from||c.to.revision!==range.to||
    !Array.isArray(c.editions)||c.editions.length!==range.to-range.from+1||!c.editions.every((v,i)=>pin(v)&&v.revision===range.from+i&&typeof v.actor==='string'&&Number.isFinite(Date.parse(v.createdAt))&&(v.revision===1?v.reason===null:typeof v.reason==='string'))||
    !same(eventPin(c.editions[0]),eventPin(c.from))||!same(eventPin(c.editions.at(-1)),eventPin(c.to))||!Array.isArray(c.categories)||c.categories.length!==Object.keys(costCategories).length||!c.totals||!ties(c.totals,c.fromTotals,c.toTotals))return false;
  for(const category of Object.keys(costCategories)){
    const line=c.categories.find(r=>r.category===category);if(!line||line.from?.category!==category||line.to?.category!==category||typeof line.changed!=='boolean'||!Array.isArray(line.reasons)||!ties(line,line.from,line.to))return false;
    const normalize=row=>({overlapCents:'0',eligibleOverlapCents:'0',...row});
    if(line.changed!==Boolean(line.reasons.length)||!line.changed&&!same(normalize(line.from),normalize(line.to)))return false;
    let last=range.from;for(const change of line.reasons){const e=c.editions.find(x=>x.revision===change.revision);if(!e||change.revision<=last||e.reason!==change.reason||typeof change.basis!=='string')return false;last=change.revision;}
  }
  for(const [side,total] of [['from',c.fromTotals],['to',c.toTotals]]){
    for(const k of [...Object.keys(forecastAmounts),'overlapCents','eligibleOverlapCents']){
      if(c.categories.reduce((sum,l)=>sum+BigInt(l[side][k]??'0'),0n)!==BigInt(total[k]??'0'))return false;
    }
  }
  const {sha256,...body}=c;return await handoffReportHash(body)===sha256;
}
