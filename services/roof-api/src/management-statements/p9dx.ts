import {coverage} from './coverage.js';
import {latest,note,rule} from './model.js';
export const actions=[rule('P9DX',(env,d)=>{
  latest(env,'inspect_management_chart');
  return {data:{reason:note(d.reason)},result:{coverage:coverage(env)}};
})];
