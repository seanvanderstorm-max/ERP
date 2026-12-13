import {edition,note,rule,type Rule} from './model.js';
import {editable} from './dimensions.js';
import {calculateBudget} from './budget-report.js';
export const actions:Rule[]=[rule('P9BR',(env,d)=>{
  editable(env);const report=calculateBudget(env);
  return {data:{reason:note(d.reason)},result:{basis:edition(env.history.at(-1)!),report}};
})];
