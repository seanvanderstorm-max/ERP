import {conflict,edition,note,requireEvent,rule} from './model.js';
export const actions=[rule('P9DI',(env,d)=>{
  const movement=requireEvent(env,d.movement,'explain_equity_movement'),r=movement.result,opening=requireEvent(env,movement.data.opening,'open_equity_bridge');
  const calculated=BigInt(r.openingEquityCents)+BigInt(r.currentEarningsCents)+BigInt(r.capitalMovementCents)+BigInt(r.noncashEquityCents);
  const difference=BigInt(opening.result.reportedEquityCents)-calculated;
  if(difference!==0n)return conflict('Calculated closing equity: ' +String(calculated)+' cents. Sealed equity: '+opening.result.reportedEquityCents+' cents. Difference: '+String(difference)+' cents.');
  return {data:{movement:edition(movement),reason:note(d.reason)},result:{basisSha256:r.basisSha256,
    calculatedEquityCents:String(calculated),reportedEquityCents:opening.result.reportedEquityCents,differenceCents:String(difference)}};
})];
