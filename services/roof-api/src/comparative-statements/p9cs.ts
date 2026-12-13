import {exceptionRegister} from './exceptions.js';
import {code,conflict,latest,note,rule} from './model.js';
export const actions=[rule('P9CS',(env,d)=>{
  const account=code(d.code),explanation=note(d.explanation),register=exceptionRegister(env);
  if(latest(env,'list_material_exceptions').result.register.registerSha256!==register.registerSha256)return conflict('Refresh the exception register with the current thresholds.');
  const row=register.rows.find(r=>r.code===account);if(!row)return conflict('Choose an account in the current material exception register.');
  return {data:{code:account,explanation,reason:note(d.reason)},result:{variance:row,registerSha256:register.registerSha256}};
})];
