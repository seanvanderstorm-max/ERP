import {managementBasis} from './review-basis.js';
import {editable} from './source-close.js';
import {latest,note,rule} from './model.js';
export const actions=[rule('P9EB',async(env,d)=>{
  editable(env);latest(env,'inspect_management_chart');
  const basis=await managementBasis(env);
  return {data:{reason:note(d.reason)},result:{basis,set:{state:'submitted'}}};
})];
