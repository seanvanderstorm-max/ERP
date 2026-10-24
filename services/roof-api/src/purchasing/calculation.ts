import {ApiError} from '../domain/errors.js';
import {calculateEstimate,exact,estimateText} from '../estimates/calculation.js';
import {stableJSON} from '../estimates/service.js';
type V=Record<string,any>;
const fail=(message:string):never=>{throw new ApiError('INVALID_PURCHASE',400,message);};
export function purchaseTerms(input:V){
 exact(input,['title','destination','neededBy','lineKeys','taxCents','chargeCents','chargeReason']);
 const neededBy=input.neededBy;
 if(typeof neededBy!=='string'||!/^20\d{2}-\d{2}-\d{2}$/.test(neededBy)||!Number.isFinite(Date.parse(neededBy))||new Date(neededBy).toISOString().slice(0,10)!==neededBy)fail('Valid needed-by date required');
 if(!Array.isArray(input.lineKeys)||!input.lineKeys.length||input.lineKeys.length>100||input.lineKeys.some((k:any)=>typeof k!=='string'||!/^[-A-Za-z0-9_]{1,64}$/.test(k))||new Set(input.lineKeys).size!==input.lineKeys.length)fail('Select unique approved estimate lines');
 const cents=(v:any)=>{if(typeof v!=='string'||!/^(0|[1-9]\d{0,13})$/.test(v))fail('Explicit nonnegative integer cents required');return v;};
 return {title:estimateText(input.title,200,true),destination:estimateText(input.destination,1000,true),neededBy,lineKeys:[...input.lineKeys].sort(),taxCents:cents(input.taxCents),chargeCents:cents(input.chargeCents),chargeReason:estimateText(input.chargeReason,2000,true)};
}
export function purchaseCalculation(estimate:V,terms:V){
 const t=purchaseTerms(terms),calculated=calculateEstimate(estimate.commercial,estimate.sourceSnapshot);
 if(calculated.unresolved.length||stableJSON(calculated)!==stableJSON(estimate.totals))throw new ApiError('PURCHASE_INTEGRITY',503,'Approved estimate calculation does not reconcile');
 const all=estimate.commercial.assemblies.flatMap((a:V)=>a.lines.map((l:V)=>({...l,assembly:a.label}))),lines=t.lineKeys.map((key:string)=>{
  const l=all.find((l:V)=>l.key===key),total=calculated.lines.find(l=>l.key===key);
  if(!l||l.category!=='material'||!total?.costCents)fail('Only priced material lines can be selected for supplier preparation');
  const scaled=(s:string,p:number)=>{const [w,f='']=s.split('.');return BigInt(w!)*10n**BigInt(p)+BigInt(f.padEnd(p,'0'));};
  const q=scaled(l.quantity,6)*(10000n+scaled(l.wastePercent,2));
  // Ten decimal places preserve the approved waste calculation without rounding order quantities down.
  const raw=q.toString().padStart(11,'0'),quantity=(raw.slice(0,-10)+'.'+raw.slice(-10)).replace(/\.?0+$/,'');
  return {key:l.key,label:l.label,assembly:l.assembly,unit:l.unit,baseQuantity:l.quantity,wastePercent:l.wastePercent,quantity,unitCost:l.unitCost,costCents:total!.costCents,quantityBasis:l.quantityBasis,sourceNote:l.sourceNote,priceProvenance:l.priceProvenance,...(l.takeoffBinding?{takeoffBinding:l.takeoffBinding}:{})};
 });
 const subtotal=lines.reduce((n:bigint,l:V)=>n+BigInt(l.costCents),0n),total=subtotal+BigInt(t.taxCents)+BigInt(t.chargeCents);
 if(total>100000000000000n)fail('Purchase total exceeds supported limit');
 return {currency:'USD',lines,subtotalCents:subtotal.toString(),taxCents:t.taxCents,chargeCents:t.chargeCents,totalCents:total.toString(),financialEffect:'none',supplierIssued:false};
}
