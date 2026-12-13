import {bad,code,note,rule,type Rule,type V} from './model.js';
import {editable} from './dimensions.js';
import {lineByCode,saveLine,spread} from './plan-lines.js';
export const actions:Rule[]=[rule('P9BG',(env,d)=>{
  editable(env);const line=lineByCode(env,d.lineRef,['annual']),profile=env.book.profiles.find((p:V)=>p.code===code(d.profile));
  if(!profile)return bad('Choose a seasonality profile from this budget.');
  return {data:{lineRef:line.code,profile:profile.code,reason:note(d.reason)},
    result:saveLine({...line,profile:profile.code},spread(line.annualCents,profile.weights))};
})];
