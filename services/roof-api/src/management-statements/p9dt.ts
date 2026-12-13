import {sourceChart} from './source-chart.js';
import {note,rule} from './model.js';
export const actions=[rule('P9DT',(env,d)=>{
  const chart=sourceChart(env);
  return {data:{reason:note(d.reason)},result:{chart,set:{chartSha256:chart.chartSha256}}};
})];
