import {variances} from './variance.js';
import {latest,note,rule} from './model.js';
export const actions=[rule('P9CP',(env,d)=>{
  latest(env,'compare_income');latest(env,'compare_balance_sheets');
  return {data:{reason:note(d.reason)},result:{rows:variances(env),percentBasis:'absolute_prior_balance'}};
})];
