import type {V} from '../claims/amendment-base.js';
import {quantity,quantityText} from '../material-receipts/calculation.js';
export function laborHours(packet:V,cutoff:string){
 const lines=packet.budget.snapshot.commercial.assemblies.flatMap((a:V)=>a.lines).filter((l:V)=>l.category==='labor');
 const planned=lines.filter((l:V)=>l.unit==='hour');
 const records=packet.records.filter((r:V)=>r.root.kind==='allocation');
 const accepted=records.flatMap((r:V)=>{const s=r.effective?.snapshot;return s&&s.packet.calculation.accountingDate<=cutoff?s.packet.calculation.lines.filter((l:V)=>l.category==='labor'&&l.unit==='hour').map((l:V)=>({hours:l.quantity,id:r.effective.versionId})):[];});
 const pending=records.filter((r:V)=>{const s=r.root;return s.state!=='accepted'&&s.packet.calculation.accountingDate<=cutoff&&s.packet.calculation.lines.some((l:V)=>l.category==='labor'&&l.unit==='hour');}).length;
 const estimate=planned.reduce((n:bigint,l:V)=>n+quantity(l.quantity),0n),actual=accepted.reduce((n:bigint,l:V)=>n+quantity(l.hours),0n);
 return {estimated:planned.length?quantityText(estimate):null,reviewed:accepted.length?quantityText(actual):null,otherUnits:lines.length-planned.length,pending,editions:[...new Set(accepted.map((l:V)=>l.id))]};
}