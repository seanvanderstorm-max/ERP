import {proposalHash} from '../proposals/presentation.js';
import {abs,variances} from './variance.js';
import {latest,type Env,type V} from './model.js';
export function exceptionRegister(env:Env){
  const setting=latest(env,'set_materiality');
  const amount=BigInt(setting.data.amountCents),pct=BigInt(setting.data.basisPoints);
  const rows:V[]=variances(env).filter(r=>{
    const delta=abs(BigInt(r.changeCents)),base=abs(BigInt(r.priorCents));
    return delta!==0n&&(amount>0n&&delta>=amount||pct>0n&&base>0n&&delta*10000n>=pct*base);
  });
  return {rows,threshold:env.book.threshold,thresholdSha256:setting.sha256,registerSha256:proposalHash({rows,setting:setting.sha256})};
}
