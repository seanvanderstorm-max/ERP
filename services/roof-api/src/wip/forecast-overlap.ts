import {bad,sha,type V} from '../claims/amendment-base.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {exact} from '../estimates/calculation.js';
import {workpaperConflict} from './contract-facts.js';

export function overlapInputs(value:unknown):V[]{
  if(!Array.isArray(value))return bad('Supply the reviewed commitments that are already included in the remaining estimate.');
  const keys=new Set<string>();return value.map((r:V)=>{
    exact(r,['key','sourceSha256','amountCents','eligibleAmountCents','basis']);
    if(!sha(r.key)||!sha(r.sourceSha256)||keys.has(r.key)||typeof r.amountCents!=='string'||!/^[1-9]\d{0,14}$/.test(r.amountCents)||
      typeof r.eligibleAmountCents!=='string'||!/^(0|[1-9]\d{0,14})$/.test(r.eligibleAmountCents)||BigInt(r.eligibleAmountCents)>BigInt(r.amountCents))return bad('Choose each source once, with a positive overlap and eligible cents within that amount.');
    keys.add(r.key);return {key:r.key,sourceSha256:r.sourceSha256,amountCents:r.amountCents,eligibleAmountCents:r.eligibleAmountCents,
      basis:sourceParagraph(r.basis,1000,'the evidence showing where the committed work already appears in the estimate')};
  }).sort((a,b)=>a.key.localeCompare(b.key));
}
export const retainedOverlap=(r:V)=>({key:r.key,sourceSha256:r.sourceSha256,amountCents:r.amountCents,eligibleAmountCents:r.eligibleAmountCents,basis:r.basis});
export function sourcedOverlaps(inputs:V[],commitments:V[]):V[]{
  const available=new Map(commitments.map(g=>[g.key,g]));
  return inputs.map(r=>{
    const group=available.get(r.key),s=group?.source;
    if(group?.status!=='available'||!s?.eligibleForForecast||s.sha256!==r.sourceSha256||BigInt(r.amountCents)>BigInt(s.remainingCents))
      return workpaperConflict('Refresh the commitment and limit the overlap to that exact outstanding source line.');
    return {...r,category:s.category,source:s};
  });
}
export function categoryOverlap(category:V,inputs:V,overlaps:V[]){
  let gross=0n,eligible=0n;for(const r of overlaps)if(r.category===category.category){gross+=BigInt(r.amountCents);eligible+=BigInt(r.eligibleAmountCents);}
  if(gross){
    const commitment=BigInt(category.commitmentCents),eligibleCommitment=BigInt(inputs.eligibleCommitmentCents);
    const estimate=BigInt(inputs.remainingEstimateCents),eligibleEstimate=BigInt(inputs.eligibleRemainingEstimateCents);
    if(gross>commitment||gross>estimate||eligible>eligibleCommitment||eligible>eligibleEstimate||gross-eligible>commitment-eligibleCommitment||gross-eligible>estimate-eligibleEstimate)
      return workpaperConflict('The overlap must fit the gross, eligible and excluded portions of both the category commitment and its remaining estimate.');
  }return {gross,eligible};
}
