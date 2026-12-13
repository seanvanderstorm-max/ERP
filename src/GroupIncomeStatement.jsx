import React from 'react';
import {AmountSection} from './GroupBalanceSheet.jsx';
import {GroupReviewPanel} from './GroupReviewPanel.jsx';
import {showCents} from './lib/inventory-money.mjs';
export function IncomeStatement({statement:s}){
  return <><AmountSection title="Group revenue" rows={s.income} total={s.revenueCents}/>
    <AmountSection title="Cost of sales" rows={s.costOfSales} total={s.costOfSalesCents}/>
    <p>Gross profit · {showCents(s.grossProfitCents)}</p>
    <AmountSection title="Operating expenses" rows={s.expenses} total={s.operatingExpenseCents}/>
    <p><strong>Net income · {showCents(s.netIncomeCents)}</strong></p></>;
}
export default function GroupIncomeStatement({detail}){
  return <GroupReviewPanel detail={detail} action="prepare_group_income_statement" title="Group income statement">{e=><IncomeStatement statement={e.result.statement}/>}</GroupReviewPanel>;
}
