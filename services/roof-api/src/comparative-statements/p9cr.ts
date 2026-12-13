import {exceptionRegister} from './exceptions.js';
import {note,rule} from './model.js';
export const actions=[rule('P9CR',(env,d)=>{
  const register=exceptionRegister(env);
  return {data:{reason:note(d.reason)},result:{register,set:{materialAccounts:register.rows.map(r=>r.code)}}};
})];
