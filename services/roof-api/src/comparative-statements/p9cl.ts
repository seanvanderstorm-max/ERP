import {comparedRows} from './chart.js';
import {code,conflict,latest,note,rule} from './model.js';
export const actions=[rule('P9CL',(env,d)=>{
  latest(env,'compare_chart_coverage');
  const {rows}=comparedRows(env),priorCode=code(d.priorCode),currentCode=code(d.currentCode);
  const prior=rows.find(x=>x.priorCode===priorCode&&x.status==='discontinued'),current=rows.find(x=>x.currentCode===currentCode&&x.status==='new');
  if(!prior||!current||prior.classification!==current.classification)return conflict('Choose a discontinued account and an unused new account of the same class.');
  if(env.book.chartValidation)return conflict('Start a new comparison to revise a validated account mapping.');
  return {data:{priorCode,currentCode,reason:note(d.reason)},result:{priorCode,currentCode,classification:prior.classification}};
})];
