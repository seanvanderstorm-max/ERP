import {corrupt,type V} from './model.js';
export function cashAttribution(plan:V){
 return (plan.weeks as V[]).flatMap(w=>['inflow','outflow'].map(direction=>{
   let assigned=0n,unassigned=0n;
   for(const line of plan.lines??[]){if(line.confidence==='scenario'||line.direction!==direction||line.date>w.endOn||w.week!==1&&line.date<w.startOn)continue;
    if(line.source?.jobId||line.jobId)assigned+=BigInt(line.amountCents);else unassigned+=BigInt(line.amountCents);}
   const control=w[direction+'Cents'];if(assigned+unassigned!==BigInt(control))return corrupt();
   return {start:w.startOn,direction,assignedCents:String(assigned),unassignedCents:String(unassigned),controlCents:control};
 }));
}