import {proposalHash} from '../proposals/presentation.js';
import {cashOpening,linked} from './cash-bridge.js';
import {exceptionRegister} from './exceptions.js';
import {conflict,edition,latest,note,requireEvent,rule,type V} from './model.js';
export const actions=[rule('P9DL',(env,d)=>{
  const checks=requireEvent(env,d.checks,'check_statement_ties');
  if(checks.sha256!==latest(env,checks.action).sha256)return conflict('Review the current cross-statement check.');
  const cash=requireEvent(env,checks.data.cash,'reconcile_closing_cash'),equity=requireEvent(env,checks.data.equity,'reconcile_closing_equity');
  const {open,basis}=cashOpening(env,cash.data.opening),comment=linked(env,'annotate_comparison','checks',checks);
  const income=requireEvent(env,checks.result.income,'compare_income'),balance=requireEvent(env,checks.result.balance,'compare_balance_sheets');
  const operating=requireEvent(env,cash.result.operating,'calculate_operating_cash'),investing=requireEvent(env,cash.result.investing,'calculate_investing_cash');
  const financing=requireEvent(env,cash.result.financing,'calculate_financing_cash'),disclosure=requireEvent(env,cash.result.noncash,'disclose_noncash_activity');
  const movement=requireEvent(env,equity.data.movement,'explain_equity_movement'),start=requireEvent(env,movement.data.opening,'open_equity_bridge');
  if([cash,equity,checks,comment,open,operating,investing,financing,disclosure,movement,start,income,balance].some(e=>e.actor===env.ctx.subject))
    return conflict('Another person must approve the prepared statements, financing evidence and commentary.');
  if([cash,equity,operating,investing,financing,disclosure,movement,start].some(e=>latest(env,e.action).sha256!==e.sha256))
    return conflict('Refresh the cross-check using the latest cash and equity schedules.');
  const register=exceptionRegister(env);
  const exceptions=register.rows.map((row:V)=>{
    const explanation=env.history.findLast(e=>e.action==='explain_variance'&&e.data.code===row.code&&e.result.registerSha256===register.registerSha256);
    const decision=explanation&&env.history.findLast(e=>e.action==='review_variance'&&e.data.explanation.sha256===explanation.sha256);
    if(!explanation||decision?.data.decision!=='approve')return conflict('An independent decision is required on material variance '+row.code+'.');
    return {code:row.code,explanation:explanation.data.explanation,explanationEdition:edition(explanation),reviewEdition:edition(decision)};
  });
  const report={schema:'roofus-comparative-statements-v1',currency:'USD',basis,workbookId:env.workbookId,
    income:income.result.statement,balance:balance.result.statement,cash:{...cash.result,operating:operating.result,
      investing:investing.result,financing:financing.result,noncash:disclosure.result},equity:{...equity.result,opening:start.result,movement:movement.result},
    checks:checks.result,exceptions,commentary:comment.data.commentary,editions:[open,operating,investing,financing,disclosure,cash,start,movement,equity,checks,comment,income,balance].map(edition)};
  return {data:{checks:edition(checks),reason:note(d.reason)},result:{periods:basis.periods,packetSha256:proposalHash(report),report}};
})];
