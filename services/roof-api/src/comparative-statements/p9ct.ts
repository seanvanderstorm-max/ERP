import {exceptionRegister} from './exceptions.js';
import {bad,conflict,edition,note,requireEvent,rule} from './model.js';
export const actions=[rule('P9CT',(env,d)=>{
  const e=requireEvent(env,d.explanation,'explain_variance');
  if(!['approve','request_changes'].includes(d.decision))return bad('Select a review decision.');
  if(e.actor===env.ctx.subject)return conflict('A different person must review the explanation.');
  const register=exceptionRegister(env),current=env.history.findLast(x=>x.action==='explain_variance'&&x.data.code===e.data.code);
  if(e.result.registerSha256!==register.registerSha256||current?.sha256!==e.sha256||
    env.history.some(x=>x.action==='review_variance'&&x.data.explanation.sha256===e.sha256))return conflict('Review a current explanation without an existing decision.');
  return {data:{explanation:edition(e),decision:d.decision,reason:note(d.reason)},result:{code:e.data.code,changeCents:e.result.variance.changeCents,decision:d.decision}};
})];
