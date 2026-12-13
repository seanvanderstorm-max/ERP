import {flowSummary} from './cash-bridge.js';
import {note,rule} from './model.js';
export const actions=[rule('P9DC',(env,d)=>{
  const flow=flowSummary(env,d.opening,'investing');
  return {data:{opening:flow.open,reason:note(d.reason)},result:{...flow,netFlowCents:flow.movementCents}};
})];
