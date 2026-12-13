import {editable} from './source-close.js';
import {code,conflict,note,rule,wording,type V} from './model.js';
export const actions=[rule('P9DR',(env,d)=>{
  editable(env);const department={code:code(d.code),label:wording(d.label,100,'a department name')};
  if(env.book.departments.some((x:V)=>x.code===department.code))return conflict('The department code is already registered.');
  return {data:{...department,reason:note(d.reason)},result:{department,set:{departments:[...env.book.departments,department]}}};
})];
