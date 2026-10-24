import {calculateEstimate} from '../estimates/calculation.js';
import {stableJSON} from '../estimates/service.js';
import {ApiError} from '../domain/errors.js';
type V=Record<string,any>;
export function contractHandoff(source:V){
 const e=source.estimate,p=source.delivery.sourceSnapshot.presentation,t=calculateEstimate(e.commercial,e.sourceSnapshot);
 if(t.unresolved.length||stableJSON(t)!==stableJSON(e.totals)||t.totalCents!==p.totals.totalCents||t.netSalesCents!==p.totals.netSalesCents||t.taxCents!==p.totals.taxCents)throw new ApiError('CONTRACT_INTEGRITY',503,'Signed price and approved estimate calculation do not reconcile');
 const lines=e.commercial.assemblies.flatMap((a:V)=>a.lines.map((l:V)=>{const v=t.lines.find((v:V)=>v.key===l.key)!;return {key:l.key,assembly:a.label,label:l.label,category:l.category,quantity:l.quantity,unit:l.unit,wastePercent:l.wastePercent,quantityBasis:l.quantityBasis,sourceNote:l.sourceNote,plannedCostCents:v.costCents,netSalesCents:v.netSalesCents,taxCents:v.taxCents};}));
 return {version:'contract-handoff-v1',mode:'synthetic',legalAccepted:false,currency:'USD',customerTerms:p,contractPrice:{netSalesCents:t.netSalesCents,taxCents:t.taxCents,totalCents:t.totalCents},plannedBudget:{status:'baseline_planned',costCents:t.costCents,costByCategory:t.costByCategory,lines},inspectionLimitations:e.sourceSnapshot.findings.accessNotes,financialEffect:'none'};
}
