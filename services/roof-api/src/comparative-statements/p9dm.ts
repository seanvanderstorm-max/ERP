import {comparativeCSV} from './statement-export.js';
import {note,pin,rule} from './model.js';
export const actions=[rule('P9DM',(env,d)=>{
  const approval=pin(d.approval),{bytes,...result}=comparativeCSV(env,approval);
  return {data:{approval,reason:note(d.reason)},result};
})];
