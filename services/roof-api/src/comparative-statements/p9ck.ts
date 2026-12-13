import {comparedRows} from './chart.js';
import {note,rule} from './model.js';
export const actions=[rule('P9CK',(env,d)=>{
  const chart=comparedRows(env);
  return {data:{reason:note(d.reason)},result:{chart,set:{coverage:chart.rows.map(({code,status,classificationConflict})=>({code,status,classificationConflict}))}}};
})];
