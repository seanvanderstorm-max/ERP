import React from 'react';
import {showCents} from './lib/inventory-money.mjs';
import {GroupReviewPanel} from './GroupReviewPanel.jsx';
import {GroupTable} from './GroupTables.jsx';

export function TrialTable({report}){
  const columns=[['code','Code'],['label','Account'],['sourceDebitCents','Source debit'],['sourceCreditCents','Source credit'],
    ['eliminationDebitCents','Elimination debit'],['eliminationCreditCents','Elimination credit'],
    ['adjustmentDebitCents','Adjustment debit'],['adjustmentCreditCents','Adjustment credit'],['debitCents','Final debit'],['creditCents','Final credit']];
  return <><p>{report.periodStart} to {report.periodEnd} · USD · Debits {showCents(report.debitCents)} · Credits {showCents(report.creditCents)}</p>
    <GroupTable title="Adjusted balances by group account" rows={report.rows} columns={columns}/></>;
}
export default function GroupAdjustedTrial({detail}){
  return <GroupReviewPanel detail={detail} action="build_adjusted_group_trial" title="Adjusted group trial balance">{e=><TrialTable report={e.result.report}/>}</GroupReviewPanel>;
}
