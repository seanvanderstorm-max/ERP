import {outlookCSV} from './outlook-csv.js';
import {note,pin,rule,type Rule} from './model.js';
export const actions:Rule[]=[rule('P9CG',(env,d)=>{
  const approval=pin(d.approval),{bytes,...result}=outlookCSV(env,approval);
  return {data:{approval,reason:note(d.reason)},result};
})];
