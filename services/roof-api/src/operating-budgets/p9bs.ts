import {conflict,edition,note,requireEvent,rule,type Rule,type V} from './model.js';
import {editable} from './dimensions.js';
import {lineByCode} from './plan-lines.js';
export const actions:Rule[]=[rule('P9BS',(env,d)=>{
  editable(env);const report=requireEvent(env,d.report,'calculate_budget');
  if(report.sha256!==env.history.at(-1)!.sha256)return conflict('Recalculate the budget after the latest change.');
  return {data:{report:edition(report),reason:note(d.reason)},result:{totals:report.result.report.totals,set:{state:'submitted'}}};
}),{phase:'P9BS',action:'withdraw_budget_line',title:'Withdraw a draft budget line',scope:'budget',review:false,
  fields:[{key:'lineRef',label:'Budget line',type:'line'},{key:'reason',label:'Budget note',type:'textarea'}],
  execute(env,d){
    editable(env);const line=lineByCode(env,d.lineRef);
    const dependent=env.book.lines.find((item:V)=>item.lineRef===line.code);
    if(dependent)return conflict('Withdraw dependent line '+dependent.code+' before changing '+line.code+'.');
    const pool=env.book.pools.find((p:V)=>p.line===line.code)??null;
    return {data:{lineRef:line.code,reason:note(d.reason)},result:{withdrawn:line,withdrawnPool:pool}};
  }}];
