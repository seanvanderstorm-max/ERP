import React from 'react';
import {GroupTable} from './GroupTables.jsx';
import {GroupReviewPanel,ResultFacts} from './GroupReviewPanel.jsx';
export default function GroupAggregate({detail}){
  return <GroupReviewPanel detail={detail} action="aggregate_balances" title="Aggregate before eliminations">{e=>{
    const r=e.result;
    return <><GroupTable title="Mapped balances before eliminations" rows={r.accounts} columns={[['code','Group code'],['label','Account'],['sourceDebitCents','Debits'],['sourceCreditCents','Credits']]}/>
      <ResultFacts result={r.totals}/>
      <details><summary>Entity contributions</summary><GroupTable title="Released entity balances" rows={r.sourceEditions}
        columns={[['legalName','Entity'],['sourceReference','Source report'],['totalDebitCents','Debits'],['totalCreditCents','Credits']]}/></details></>;
  }}</GroupReviewPanel>;
}
