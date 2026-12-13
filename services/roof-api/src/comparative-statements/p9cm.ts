import {comparedRows} from './chart.js';
import {conflict,latest,note,rule} from './model.js';
export const actions=[rule('P9CM',(env,d)=>{
  latest(env,'compare_chart_coverage');const {rows,chartSha256}=comparedRows(env);
  if(rows.some(r=>r.classificationConflict))return conflict('An account changed statement classification. Correct the source or use a new comparison.');
  return {data:{reason:note(d.reason)},result:{chartSha256,rowCount:rows.length,set:{chartValidation:chartSha256,accounts:rows}}};
})];
