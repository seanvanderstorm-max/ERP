import {outlookPacket} from './outlook-approval.js';
import {requireCurrentOutlook} from './rolling-outlook.js';
import {conflict,edition,latest,note,requireEvent,rule,type Rule} from './model.js';
export const actions:Rule[]=[rule('P9CF',(env,d)=>{
  const outlook=requireEvent(env,d.outlook,'build_rolling_outlook');
  if(latest(env,'build_rolling_outlook').sha256!==outlook.sha256)return conflict('Review the most recently prepared outlook.');
  requireCurrentOutlook(env,outlook);
  if(env.history.some(e=>e.action==='approve_outlook'&&e.data.outlook.sha256===outlook.sha256))return conflict('This outlook already has an approval.');
  const packet=outlookPacket(env,outlook);
  if(outlook.actor===env.ctx.subject||packet.explanations.some(e=>e.actor===env.ctx.subject))
    return conflict('An independent controller must review the prepared outlook and its explanations.');
  return {data:{outlook:edition(outlook),reason:note(d.reason)},result:packet};
})];
