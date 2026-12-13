import {field,type Rule,type V} from './model.js';
import {why} from './lines.js';
export function confidenceBridge(plan:V){
 let committed=BigInt(plan.openingCents),expected=committed,scenario=committed;
 return {weeks:plan.weeks.map((w:V)=>{const rows:V[]=plan.lines.filter((l:V)=>l.date<=w.endOn&&(w.week===1||l.date>=w.startOn)),r:V={week:w.week,startOn:w.startOn,endOn:w.endOn,lines:rows.map(l=>({id:l.id,revision:l.revision,sha256:l.sha256,confidence:l.confidence,amountCents:l.amountCents,direction:l.direction}))};
   for(const band of ['committed','expected','scenario'])for(const dir of ['inflow','outflow']){
     const sum=rows.filter(l=>l.confidence===band&&l.direction===dir).reduce((n,l)=>n+BigInt(l.amountCents),0n);r[band+(dir==='inflow'?'InCents':'OutCents')]=String(sum);}
   const net=(b:string)=>BigInt(r[b+'InCents'])-BigInt(r[b+'OutCents']);committed+=net('committed');expected+=net('committed')+net('expected');scenario+=net('committed')+net('expected')+net('scenario');
   return {...r,committedEndingCents:String(committed),expectedEndingCents:String(expected),scenarioEndingCents:String(scenario)};})};
}
export const actions:Rule[]=[{phase:'P9S',action:'review_confidence_bridge',title:'Review the weekly confidence bridge',fields:[field('reason','Confidence review note','textarea')],
 project(plan,events){if(events.some(e=>e.action==='review_confidence_bridge'))plan.confidenceBridge=confidenceBridge(plan);},
 async execute(env,d){return {data:{reason:why(d.reason)},result:confidenceBridge(env.plan!)};}}];
