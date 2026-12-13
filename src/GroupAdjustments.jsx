import React from 'react';
import {GroupReviewPanel} from './GroupReviewPanel.jsx';
import {GroupTable} from './GroupTables.jsx';
export default function GroupAdjustments({detail}){
  return <GroupReviewPanel detail={detail} action="propose_adjustment" title="Group adjustment proposals">{e=>
    <><p>{e.data.label}</p><GroupTable title="Proposed adjustment lines" rows={e.data.rows}
      columns={[['code','Group code'],['label','Account'],['debitCents','Debit'],['creditCents','Credit']]}/></>}</GroupReviewPanel>;
}
