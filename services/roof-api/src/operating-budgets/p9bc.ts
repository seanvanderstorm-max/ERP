import {code,note,rule,wording,type Rule} from './model.js';
import {editable,unique} from './dimensions.js';
export const actions:Rule[]=[rule('P9BC',(env,d)=>{
  editable(env);const department={code:code(d.code),label:wording(d.label,160,'a department name')};
  unique(env.book.departments,'code',department.code);
  return {data:{...department,reason:note(d.reason)},result:{department,set:{departments:[...env.book.departments,department]}}};
})];
