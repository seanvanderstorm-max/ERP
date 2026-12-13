import {proposalHash} from '../proposals/presentation.js';
import {type V} from './model.js';
export function incomeStatement(trial:V){
  const income:V[]=[],costOfSales:V[]=[],expenses:V[]=[];
  let revenue=0n,directCost=0n,operatingExpense=0n;
  for(const row of trial.rows){
    if(!['income','cost_of_sales','expense'].includes(row.classification))continue;
    const isIncome=row.classification==='income',sign=isIncome?-1n:1n;
    const amount=BigInt(row.netDebitCents)*sign;
    const line={code:row.code,label:row.label,classification:row.classification,amountCents:String(amount),
      sourceCents:String(sign*(BigInt(row.sourceDebitCents)-BigInt(row.sourceCreditCents))),
      eliminationCents:String(sign*(BigInt(row.eliminationDebitCents)-BigInt(row.eliminationCreditCents))),
      adjustmentCents:String(sign*(BigInt(row.adjustmentDebitCents)-BigInt(row.adjustmentCreditCents)))};
    if(isIncome){income.push(line);revenue+=amount;}
    else if(row.classification==='cost_of_sales'){costOfSales.push(line);directCost+=amount;}
    else{expenses.push(line);operatingExpense+=amount;}
  }
  const statement={currency:'USD',periodStart:trial.periodStart,periodEnd:trial.periodEnd,trialSha256:trial.reportSha256,
    income,costOfSales,expenses,revenueCents:String(revenue),costOfSalesCents:String(directCost),grossProfitCents:String(revenue-directCost),
    operatingExpenseCents:String(operatingExpense),expenseCents:String(directCost+operatingExpense),netIncomeCents:String(revenue-directCost-operatingExpense)};
  return {...statement,statementSha256:proposalHash(statement)};
}
