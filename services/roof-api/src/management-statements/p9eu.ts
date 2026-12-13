import {managementJSON} from './management-archive.js';
import {note,pin,rule} from './model.js';
export const actions=[rule('P9EU',(env,d)=>{
  const approval=pin(d.approval),{bytes,...result}=managementJSON(env,approval);
  return {data:{approval,reason:note(d.reason)},result};
})];
