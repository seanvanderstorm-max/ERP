import {cashOpening,linked} from './cash-bridge.js';
import {conflict,edition,note,rule} from './model.js';
export const actions=[rule('P9DF',(env,d)=>{
  const {open,basis}=cashOpening(env,d.opening);
  const operating=linked(env,'calculate_operating_cash','opening',open),investing=linked(env,'calculate_investing_cash','opening',open),
    financing=linked(env,'calculate_financing_cash','opening',open),noncash=linked(env,'disclose_noncash_activity','opening',open);
  const netFlow=[operating,investing,financing].reduce((n,e)=>n+BigInt(e.result.netFlowCents),0n);
  const calculated=BigInt(open.result.openingCashCents)+netFlow,difference=BigInt(open.result.reportedClosingCents)-calculated;
  if(difference!==0n)return conflict('Calculated closing cash: '+String(calculated)+' cents. Sealed cash: '+open.result.reportedClosingCents+' cents. Difference: '+String(difference)+' cents.');
  return {data:{opening:edition(open),reason:note(d.reason)},result:{basisSha256:basis.basisSha256,netChangeCents:String(netFlow),
    openingCashCents:open.result.openingCashCents,reportedClosingCents:open.result.reportedClosingCents,calculatedClosingCents:String(calculated),
    differenceCents:String(difference),operating:edition(operating),investing:edition(investing),financing:edition(financing),noncash:edition(noncash)}};
})];
