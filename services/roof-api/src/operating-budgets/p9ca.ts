import {fiscalMonth} from './actual-source.js';
import {comparePeriod} from './monthly-variance.js';
import {note,rule,type Rule} from './model.js';
export const actions:Rule[]=[rule('P9CA',(env,d)=>{
  const month=fiscalMonth(env,d.month);
  return {data:{month,reason:note(d.reason)},result:comparePeriod(env,month)};
})];
