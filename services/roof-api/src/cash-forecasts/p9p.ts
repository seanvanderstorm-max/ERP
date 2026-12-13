import {bad,conflict,field,plus,type Rule} from './model.js';
import {linePin,replaceLine,selectedLine,why} from './lines.js';
import {cashLine} from './sources.js';
export function smallInteger(v:unknown,min:number,max:number){if(!(typeof v==='number'&&Number.isSafeInteger(v)||typeof v==='string'&&/^-?(0|[1-9]\d*)$/.test(v))||!Number.isSafeInteger(Number(v))||Number(v)<min||Number(v)>max)return bad('Enter a whole number from '+min+' to '+max+'.');return Number(v);}
export const actions:Rule[]=[{phase:'P9P',action:'defer_crew_cash',title:'Model a storm or crew delay',
 fields:[cashLine('line','Cash item to defer'),field('weeks','Weeks deferred','integer'),field('reason','Storm or crew assumption','textarea')],async execute(env,d){
  if(!env.plan!.scenario)return conflict('Open an independent scenario to model a scheduling change.');
  const l=selectedLine(env.plan,d.line),weeks=smallInteger(d.weeks,1,13),day=plus(l.date,weeks*7),reason=why(d.reason);
  return {data:{line:linePin(l),weeks,reason},result:{changes:[replaceLine(l,{date:day})],priorDate:l.date,revisedDate:day,deferredCents:l.amountCents}};}}];
