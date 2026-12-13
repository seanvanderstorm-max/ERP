import {preparedBasis} from './frozen-basis.js';
import {conflict,note,rule} from './model.js';
export const actions=[rule('P9CY',(env,d)=>{
  const changes=env.history.filter(e=>['designate_cash','classify_movement','record_noncash_pair','map_renamed_account'].includes(e.action));
  if(changes.some(e=>e.actor===env.ctx.subject)||!changes.length&&env.history[0]!.actor===env.ctx.subject)
    return conflict('A different person must review the cash flow classifications.');
  const basis=preparedBasis(env);
  return {data:{reason:note(d.reason)},result:{basisSha256:basis.basisSha256,cashCodes:basis.cashCodes,classifications:basis.classifications,noncashPairs:basis.noncashPairs}};
})];
