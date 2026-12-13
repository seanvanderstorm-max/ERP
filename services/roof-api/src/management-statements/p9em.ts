import {adjustedView} from './adjusted-view.js';
import {note,rule} from './model.js';
export const actions=[rule('P9EM',(env,d)=>{
  const result=adjustedView(env,d.analysis);
  return {data:{analysis:result.analysis,reason:note(d.reason)},result};
})];
