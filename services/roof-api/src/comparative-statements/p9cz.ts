import {preparedBasis} from './frozen-basis.js';
import {conflict,edition,note,requireEvent,rule} from './model.js';
export const actions=[rule('P9CZ',(env,d)=>{
  if(env.book.frozenBasis)return conflict('The comparison already has a frozen basis.');
  const review=requireEvent(env,d.review,'review_cash_basis'),basis=preparedBasis(env);
  const changed=env.history.some(e=>e.revision>review.revision&&['designate_cash','classify_movement','record_noncash_pair'].includes(e.action));
  if(changed||review.result.basisSha256!==basis.basisSha256)return conflict('Have a different person review the current classifications before freezing.');
  return {data:{review:edition(review),reason:note(d.reason)},result:{basis,set:{frozenBasis:basis.basisSha256,state:'frozen'}}};
})];
