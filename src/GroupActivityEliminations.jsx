import React from 'react';
import {GroupReviewPanel} from './GroupReviewPanel.jsx';
import {EliminationLines} from './GroupBalanceEliminations.jsx';
export default function GroupActivityEliminations({detail}){
  return <GroupReviewPanel detail={detail} action="eliminate_service" title="Internal service eliminations">{e=>
    <><p>Income and expense · Matched edition {e.data.match.revision}</p><EliminationLines entry={e.result.elimination}/></>}</GroupReviewPanel>;
}
