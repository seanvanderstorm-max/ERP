import React from 'react';
import {GroupReviewPanel} from './GroupReviewPanel.jsx';
import {GroupValue,human} from './GroupReportingFields.jsx';
import {OwnershipReport} from './GroupOwnership.jsx';
export default function GroupCloseReview({detail}){
  return <><OwnershipReport detail={detail}/><GroupReviewPanel detail={detail} action="prepare_group_close" title="Group close for review">{prepared=>{
    const review=detail.history.find(e=>e.action==='review_group_close'&&e.data.prepared.sha256===prepared.sha256);
    const packet=prepared.result.packet;
    return <><p><strong>{review?human(review.data.decision):'Awaiting independent review'}</strong>{review&&' · '+review.data.reason}</p>
      <GroupValue name="close" value={Object.fromEntries(Object.entries(packet).filter(([k])=>k.endsWith('Cents')))}/>
      <details><summary>Close records and verification references</summary><GroupValue name="close" value={packet}/></details></>;
  }}</GroupReviewPanel></>;
}
