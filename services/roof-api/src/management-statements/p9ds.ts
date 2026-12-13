import {editable} from './source-close.js';
import {bad,code,conflict,id,note,rule,wording,type V} from './model.js';
export const actions=[rule('P9DS',(env,d)=>{
  editable(env);const branchId=d.branchId==null?null:id(d.branchId),department=d.department==null?null:code(d.department);
  if(!branchId&&!department)return bad('Choose a registered branch, a department, or both.');
  if(branchId&&!env.book.branches.some((r:V)=>r.id===branchId)||department&&!env.book.departments.some((r:V)=>r.code===department))
    return bad('Register the branch and department on this statement first.');
  const center={code:code(d.code),label:wording(d.label,120,'a cost center name'),branchId,department};
  if(env.book.centers.some((r:V)=>r.code===center.code||r.branchId===branchId&&r.department===department))
    return conflict('Use a unique cost center code and branch/department combination.');
  return {data:{...center,reason:note(d.reason)},result:{center,set:{centers:[...env.book.centers,center]}}};
})];
