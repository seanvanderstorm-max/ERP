import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import type {V} from '../claims/amendment-base.js';
import {currentWorkpaperPair,marginPoint,pairVisible} from '../wip/margin-movement.js';
export function priceAttribution(price:V){
 const changes=price.changes.map((r:V)=>{
   const claim=r.sourceKind==='claim_amendment'||price.excludedDuplicates.some((d:V)=>d.counted.sha256===r.sha256&&d.duplicate.sourceKind==='claim_amendment');
   return {id:r.changeId,sha256:r.sha256,date:r.effectiveDate,cents:r.amountCents,claim};
 });
 return {changes,supplementCents:String(changes.reduce((n:bigint,r:V)=>r.claim?n+BigInt(r.cents):n,0n))};
}
export async function supplementMargin(c:PoolClient,now:RequestContext,job:V,cutoff:string){
 if(!['claims:read','supplements:read'].every(g=>now.grants.includes(g)))return null;
 const p=await currentWorkpaperPair(c,job,cutoff);
 if(!p||!pairVisible(now,p)||p.price.event.data.claimScope!=='available')return null;
 const point=marginPoint(p);return {...priceAttribution(p.price.event.data),signedPriceCents:point.priceCents,forecastCostCents:point.forecastCents,marginCents:point.marginCents,priceRevision:point.price.revision,forecastRevision:point.forecast.revision};
}