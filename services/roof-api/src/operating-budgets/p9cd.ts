import {fiscalMonth} from './actual-source.js';
import {rollingOutlook} from './rolling-outlook.js';
import {note,pin,rule,type Rule} from './model.js';
export const actions:Rule[]=[rule('P9CD',(env,d)=>{
  const throughMonth=fiscalMonth(env,d.throughMonth);
  const scenarioComparison=d.scenarioComparison==null?null:pin(d.scenarioComparison);
  return {data:{throughMonth,scenarioComparison,reason:note(d.reason)},result:rollingOutlook(env,throughMonth,scenarioComparison)};
})];
