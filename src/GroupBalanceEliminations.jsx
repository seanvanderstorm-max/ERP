import React from 'react';
import {GroupReviewPanel} from './GroupReviewPanel.jsx';
import {GroupTable} from './GroupTables.jsx';
import {showCents} from './lib/inventory-money.mjs';
export function EliminationLines({entry}){
  return <><p>{entry.reference} · {showCents(entry.amountCents)}</p>
    <GroupTable title="Group elimination entry" rows={entry.legs}
      columns={[['sourceEntityId','Entity'],['localCode','Local code'],['groupCode','Group code'],['debitCents','Debit'],['creditCents','Credit']]}/></>;
}
export default function GroupBalanceEliminations({detail}){
  return <GroupReviewPanel detail={detail} action="eliminate_reciprocal" title="Reciprocal balance eliminations">{e=>
    <><p>Group reporting entry · Matched edition {e.data.match.revision}</p><EliminationLines entry={e.result.elimination}/></>}</GroupReviewPanel>;
}
