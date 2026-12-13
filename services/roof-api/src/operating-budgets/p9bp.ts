import {conflict,note,rule,type Rule,type V} from './model.js';
import {editable} from './dimensions.js';
import {lineByCode} from './plan-lines.js';
export const actions:Rule[]=[rule('P9BP',(env,d)=>{
  editable(env);const source=lineByCode(env,d.lineRef,['recurring_overhead']);
  if(source.branch||source.department)return conflict('Select entity-level recurring overhead for allocation.');
  if(env.book.pools.some((p:V)=>p.line===source.code))return conflict('This overhead is already in a pool.');
  const pool={line:source.code,allocations:[]};
  return {data:{lineRef:source.code,reason:note(d.reason)},result:{pool}};
})];
