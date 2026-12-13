import {comparativeJSON} from './statement-archive.js';
import {note,pin,rule} from './model.js';
export const actions=[rule('P9DN',(env,d)=>{
  const approval=pin(d.approval),{bytes,...result}=comparativeJSON(env,approval);
  return {data:{approval,reason:note(d.reason)},result};
})];
