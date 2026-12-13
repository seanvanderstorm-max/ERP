import React from 'react';
import {GroupReviewPanel,ResultFacts} from './GroupReviewPanel.jsx';
export default function GroupSettlements({detail}){
  return <><GroupReviewPanel detail={detail} action="review_settlement_reconciliation" title="Reconciled intercompany settlements">{e=>{
    const {reference,grossCents,settledCents,remainingCents,ready,matched,issues,sourceEditions}=e.result;
    return <><p>{ready?'Both companies’ evidence agrees.':'Review the differences between the two companies.'}</p>
      <ResultFacts result={{reference,grossActivityCents:grossCents,confirmedSettledCents:settledCents,remainingCents}}/>
      <ResultFacts result={{matched,issues}}/>
      <details><summary>Company editions used for this comparison</summary><ResultFacts result={{sourceEditions}}/></details></>;
  }}</GroupReviewPanel>
  <GroupReviewPanel detail={detail} action="record_settlement" title="Intercompany settlement evidence">{e=>{
    const withdrawn=detail.history.some(h=>h.action==='withdraw_settlement'&&h.data.settlement.sha256===e.sha256);
    const corrected=detail.history.some(h=>h.action==='record_settlement'&&h.data.supersedes?.sha256===e.sha256);
    return <><p>{withdrawn?'Withdrawn settlement':corrected?'Superseded settlement':'Recorded settlement'} · Edition {e.revision}</p>
      <ResultFacts result={{reference:e.data.reference,side:e.data.side,amountCents:e.data.amountCents,settledOn:e.data.settledOn,sourceReference:e.data.sourceReference,
      totalSettledCents:e.result.settledCents,remainingCents:e.result.remainingCents,grossActivityCents:e.result.grossActivityCents}}/>
      <details><summary>Settlement source and result</summary><ResultFacts result={e.result}/></details></>;
  }}</GroupReviewPanel></>;
}
