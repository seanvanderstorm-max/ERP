import {note,pin,rule,type Rule} from './model.js';
import {compareScenario} from './scenario-report.js';
export const actions:Rule[]=[rule('P9BY',(env,d)=>{
  const scenario=pin(d.scenario);
  return {data:{scenario,reason:note(d.reason)},result:{comparison:compareScenario(env,scenario)}};
})];
