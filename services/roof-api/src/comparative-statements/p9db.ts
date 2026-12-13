import {cashOpening,flowSummary} from './cash-bridge.js';
import {note,rule} from './model.js';
export const actions=[rule('P9DB',(env,d)=>{
  const flow=flowSummary(env,d.opening,'operating'),{basis}=cashOpening(env,d.opening);
  const earnings=basis.earnings.currentCents;
  return {data:{opening:flow.open,reason:note(d.reason)},result:{...flow,earningsCents:earnings,
    netFlowCents:String(BigInt(earnings)+BigInt(flow.movementCents))}};
})];
