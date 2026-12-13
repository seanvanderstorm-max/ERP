import {cashMovements,frozenBasis,sumField} from './cash-bridge.js';
import {conflict,edition,note,requireEvent,rule} from './model.js';
export const actions=[rule('P9DH',(env,d)=>{
  const opening=requireEvent(env,d.opening,'open_equity_bridge'),{basis}=frozenBasis(env,opening.data.basis);
  const financing=env.history.findLast(e=>e.action==='calculate_financing_cash'&&e.result.basisSha256===basis.basisSha256);
  if(!financing)return conflict('Verify the documented cash capital movement for this comparison first.');
  const rows=cashMovements(basis).filter(r=>r.bucket==='equity'),noncash=sumField(rows,'excludedNoncashCents');
  return {data:{opening:edition(opening),reason:note(d.reason)},result:{basisSha256:basis.basisSha256,rows,financing:edition(financing),
    openingEquityCents:opening.result.openingEquityCents,currentEarningsCents:basis.earnings.currentCents,
    capitalMovementCents:financing.result.capitalMovementCents,capitalReference:financing.data.capitalReference,noncashEquityCents:String(noncash)}};
})];
