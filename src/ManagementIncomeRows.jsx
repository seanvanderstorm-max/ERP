import React from 'react';
import {GroupTable} from './GroupTables.jsx';

export const incomeColumns=[['revenueCents','Revenue'],['costOfSalesCents','Direct costs'],['grossProfitCents','Gross profit'],['expenseCents','Operating expenses'],['netIncomeCents','Net income']];
export function SourceIncome({chart}){
  return <><GroupTable title="Company income statement" rows={[{scope:'Company',...chart.company}]} columns={[[ 'scope','Scope'],...incomeColumns]}/>
    <GroupTable title="Sealed income and expense accounts" rows={chart.rows} columns={[['code','Account'],['label','Name'],['classification','Classification'],['amountCents','Sealed amount']]}/></>;
}
