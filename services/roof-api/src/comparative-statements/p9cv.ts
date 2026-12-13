import {classifications,movementRow} from './cash-class.js';
import {bad,conflict,note,rule} from './model.js';
export const actions=[rule('P9CV',(env,d)=>{
  const row=movementRow(env,d.code),designation=d.designation;
  if(!['cash','cash_equivalent','remove'].includes(designation))return bad('Select a cash designation.');
  if(row.classification!=='asset')return conflict('Only a verified asset balance can be treated as cash or a cash equivalent.');
  if(designation==='remove'&&classifications(env).get(row.code)!=='cash')return conflict('The account has no cash designation to remove.');
  return {data:{code:row.code,designation,reason:note(d.reason)},result:{priorCents:row.priorCents,currentCents:row.currentCents}};
})];
