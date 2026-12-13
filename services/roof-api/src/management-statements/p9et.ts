import {managementCSV} from './management-export.js';
import {note,pin,rule} from './model.js';
export const actions=[rule('P9ET',(env,d)=>{
  const approval=pin(d.approval),{bytes,...result}=managementCSV(env,approval);
  return {data:{approval,reason:note(d.reason)},result};
})];
