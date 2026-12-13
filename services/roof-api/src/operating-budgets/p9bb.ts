import {bad,id,note,rule,type Rule} from './model.js';
import {editable,unique} from './dimensions.js';
export const actions:Rule[]=[rule('P9BB',async(env,d)=>{
  editable(env);const branchId=id(d.branchId);
  if(!env.ctx.branchIds.includes(branchId))return bad('Choose an active branch in your company.');
  const row=(await env.c.query('SELECT id,name AS label FROM roof_ops.branch WHERE id=$1 AND disabled_at IS NULL',[branchId])).rows[0];
  if(!row)return bad('Choose an active branch in your company.');unique(env.book.branches,'id',branchId);
  return {data:{branchId,reason:note(d.reason)},result:{branch:row,set:{branches:[...env.book.branches,row]}}};
})];
