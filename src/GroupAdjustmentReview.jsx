import React from 'react';
import {GroupReviewPanel,ResultFacts} from './GroupReviewPanel.jsx';
import {GroupTable} from './GroupTables.jsx';
export default function GroupAdjustmentReview({detail}){
  return <><GroupReviewPanel detail={detail} action="approve_adjustment" title="Reviewed group adjustments">{e=>{
    const proposed=detail.history.find(p=>p.sha256===e.data.adjustment.sha256);
    return <><p>{proposed?.data.label} · Prepared in edition {e.data.adjustment.revision}, reviewed in edition {e.revision}</p>
      {proposed&&<GroupTable title="Approved adjustment lines" rows={proposed.data.rows} columns={[['code','Code'],['debitCents','Debit'],['creditCents','Credit']]}/>}
      <details><summary>Adjustment approval evidence</summary><ResultFacts result={e.result}/></details></>;
  }}</GroupReviewPanel><GroupReviewPanel detail={detail} action="reject_adjustment" title="Rejected group adjustments">{e=>{
    const original=detail.history.find(p=>p.sha256===e.data.adjustment.sha256);
    return <p>{original?.data.label} · Excluded from group balances · {e.data.reason}</p>;
  }}</GroupReviewPanel></>;
}
