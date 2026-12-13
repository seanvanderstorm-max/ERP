import {conflict,edition,note,requireEvent,rule,wording,type Rule} from './model.js';
export const actions:Rule[]=[rule('P9BU',(env,d)=>{
  const baseline=requireEvent(env,d.baseline,'approve_budget'),label=wording(d.label,160,'a scenario name');
  if(env.book.state!=='approved')return conflict('Approve the baseline before preparing a scenario.');
  if(env.history.some(e=>e.action==='create_scenario'&&e.data.label.toLowerCase()===label.toLowerCase()))return conflict('Choose a distinct scenario name.');
  const scenario={label,baseline:edition(baseline)};
  return {data:{...scenario,reason:note(d.reason)},result:{scenario}};
})];
