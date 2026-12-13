import {cashOpening,checkedBasis} from './cash-bridge.js';
import {conflict,edition,latest,note,requireEvent,rule} from './model.js';
export const actions=[rule('P9DJ',(env,d)=>{
  const cash=requireEvent(env,d.cash,'reconcile_closing_cash'),equity=requireEvent(env,d.equity,'reconcile_closing_equity');
  checkedBasis(cash,equity);
  const financing=requireEvent(env,cash.result.financing,'calculate_financing_cash');
  const movement=requireEvent(env,equity.data.movement,'explain_equity_movement');
  if(movement.result.financing.sha256!==financing.sha256)return conflict('Cash and equity must use the same documented capital movement.');
  const {basis}=cashOpening(env,cash.data.opening),income=latest(env,'compare_income'),balance=latest(env,'compare_balance_sheets');
  if(income.result.statement.current.netIncomeCents!==movement.result.currentEarningsCents||
      income.result.statement.prior.netIncomeCents!==basis.earnings.priorCents)
    return conflict('The equity and cash schedules must agree with the period income statements.');
  const reported=balance.result.statement.current,financialPosition=BigInt(reported.assetsCents)-BigInt(reported.liabilitiesCents);
  const equityDifference=financialPosition-BigInt(equity.result.calculatedEquityCents);
  const cashDifference=BigInt(cash.result.reportedClosingCents)-BigInt(cash.result.calculatedClosingCents);
  if(equityDifference||cashDifference||String(financialPosition)!==reported.equityCents)
    return conflict('Resolve the cross-statement differences before preparing a packet.');
  return {data:{cash:edition(cash),equity:edition(equity),reason:note(d.reason)},result:{basisSha256:basis.basisSha256,
    income:edition(income),balance:edition(balance),cashDifferenceCents:String(cashDifference),equityDifferenceCents:String(equityDifference),
    reportedEquityCents:reported.equityCents,currentEarningsCents:income.result.statement.current.netIncomeCents}};
})];
