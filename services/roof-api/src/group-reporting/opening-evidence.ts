import {conflict,historical,type Env} from './model.js';
export function verifyOpeningDeclaration(env:Env,kind:unknown){
 if(kind!=='new_company_zero')return;
 const hadDocumentedBalances=env.history.some(e=>{
  if(e.action!=='share_entity_balance')return false;
  const certified=historical(env,e.data.certification,'certify_entity_balance');
  const source=historical(env,certified.data.balance,'prepare_entity_balance');
  return source.result.totalDebitCents!=='0'||source.result.totalCreditCents!=='0';
 });
 if(hadDocumentedBalances)return conflict('A nonzero trial balance was already released for this period. Attach source evidence for the revised zero balances.');
}
