import {editable} from './source-close.js';
import {bad,conflict,id,note,rule,type V} from './model.js';
export const actions=[rule('P9DQ',async(env,d)=>{
  editable(env);const branchId=id(d.branchId);
  if(!env.ctx.branchIds.includes(branchId))return bad('Choose an active company branch.');
  if(env.book.branches.some((b:V)=>b.id===branchId))return conflict('This branch is already registered.');
  const row=(await env.c.query('SELECT id,name AS label FROM roof_ops.branch WHERE id=$1 AND disabled_at IS NULL',[branchId])).rows[0];
  if(!row)return bad('Choose an active company branch.');
  return {data:{branchId,reason:note(d.reason)},result:{branch:row,set:{branches:[...env.book.branches,row]}}};
})];
