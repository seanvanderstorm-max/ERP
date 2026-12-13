import {cashOpening,sumField} from './cash-bridge.js';
import {edition,note,rule} from './model.js';
export const actions=[rule('P9DE',(env,d)=>{
  const {open,basis}=cashOpening(env,d.opening);
  return {data:{opening:edition(open),reason:note(d.reason)},result:{basisSha256:basis.basisSha256,
    pairs:basis.noncashPairs,disclosedCents:String(sumField(basis.noncashPairs,'amountCents'))}};
})];
