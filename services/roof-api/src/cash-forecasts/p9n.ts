import {cents,field,type Rule,type V} from './model.js';
import {why} from './lines.js';
export function liquidity(plan:V,floorCents:string){const floor=BigInt(floorCents);
 const weeks=plan.weeks.map((w:V)=>{const diff=floor-BigInt(w.endingCents);return {week:w.week,startOn:w.startOn,endOn:w.endOn,endingCents:w.endingCents,shortfallCents:String(diff>0n?diff:0n)};});
 return {floorCents,weeks,firstBreach:weeks.find((w:V)=>w.shortfallCents!=='0')??null};}
export const actions:Rule[]=[{phase:'P9N',action:'set_liquidity_floor',title:'Set a cash floor and check the first breach',
 fields:[field('floorCents','Minimum ending cash','cents'),field('reason','Reserve policy basis','textarea')],
 project(plan,events){const e=events.findLast(e=>e.action==='set_liquidity_floor');const floor=e?.data.floorCents??events[0]?.result.initialFloorCents;if(floor!=null)plan.liquidity=liquidity(plan,floor);},
 async execute(env,d){const floorCents=cents(d.floorCents);return {data:{floorCents,reason:why(d.reason)},result:liquidity(env.plan!,floorCents)};}}];
