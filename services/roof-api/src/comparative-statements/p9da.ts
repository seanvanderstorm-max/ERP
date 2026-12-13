import {balanceTotal,frozenBasis} from './cash-bridge.js';
import {edition,note,rule,type V} from './model.js';
export const actions=[rule('P9DA',(env,d)=>{
  const {event,basis}=frozenBasis(env,d.basis),rows=basis.rows.filter((r:V)=>basis.cashCodes.includes(r.code));
  return {data:{basis:edition(event),reason:note(d.reason)},result:{basisSha256:basis.basisSha256,rows,
    openingCashCents:String(balanceTotal(rows,'prior')),reportedClosingCents:String(balanceTotal(rows,'current')),
    periods:basis.periods,sources:basis.sources}};
})];
