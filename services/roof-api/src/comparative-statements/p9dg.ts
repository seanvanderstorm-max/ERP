import {balanceTotal,frozenBasis} from './cash-bridge.js';
import {edition,note,rule,type V} from './model.js';
export const actions=[rule('P9DG',(env,d)=>{
  const {event,basis}=frozenBasis(env,d.basis),rows=basis.rows.filter((row:V)=>row.classification==='equity');
  const opening=balanceTotal(rows,'prior'),reported=balanceTotal(rows,'current')+BigInt(basis.earnings.currentCents);
  return {data:{basis:edition(event),reason:note(d.reason)},result:{basisSha256:basis.basisSha256,rows,sources:basis.sources,
    openingAccountCents:String(opening),priorEarningsCents:basis.earnings.priorCents,openingEquityCents:String(opening+BigInt(basis.earnings.priorCents)),reportedEquityCents:String(reported)}};
})];
