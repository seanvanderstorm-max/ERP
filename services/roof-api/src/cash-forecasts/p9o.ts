import {field,wording,type Env,type Rule,type V} from './model.js';
import {why,manual,bands,linePin,replaceLine,selectedLine} from './lines.js';
import {cashLine} from './sources.js';
export function forkResult(env:Env,title:string):V{const parent=env.plan!,head=env.history.at(-1)!;
 return {parent:{id:head.planId,revision:head.revision,sha256:head.sha256},title,startOn:parent.startOn,openingCents:parent.openingCents,
   openingEvidence:parent.openingEvidence,accountReference:parent.accountReference,initialLines:parent.lines,
   initialFloorCents:parent.liquidity?.floorCents??null,status:'active',scenario:true};}
export const actions:Rule[]=[{phase:'P9O',action:'fork_cash_scenario',title:'Create an independent cash scenario',forks:true,
 fields:[field('title','Scenario name','text'),field('reason','Scenario assumption','textarea')],async execute(env,d){
  const title=wording(d.title,160,'a scenario name');return {data:{title,reason:why(d.reason)},result:forkResult(env,title)};}
},{phase:'P9O',action:'revise_manual_cash',title:'Revise a manual cash assumption',fields:[cashLine('line','Manual cash item',['manual']),field('label','Receipt or payment','text'),field('date','Expected cash date','date'),field('direction','Cash direction','select',['inflow','outflow']),field('amountCents','Amount','cents'),field('confidence','Confidence','select',bands),field('reason','Correction basis','textarea')],
 async execute(env,d){const l=selectedLine(env.plan,d.line,l=>l.sourceKind==='manual'),data=manual(d);
 return {data:{line:linePin(l),...data},result:{changes:[replaceLine(l,data)],original:{label:l.label,date:l.date,direction:l.direction,amountCents:l.amountCents,confidence:l.confidence}}};}}];
