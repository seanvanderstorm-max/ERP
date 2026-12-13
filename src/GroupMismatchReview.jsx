import React from 'react';
import {GroupReviewPanel,ResultFacts} from './GroupReviewPanel.jsx';
import {human} from './GroupReportingFields.jsx';
import {showCents} from './lib/inventory-money.mjs';
export default function GroupMismatchReview({detail}){
  return <GroupReviewPanel detail={detail} action="review_mismatches" title="Intercompany exceptions">{e=><>
    <p>{e.result.count===0?'All declared pairs are matched.':e.result.count+' reciprocal records need attention.'}</p>
    {e.result.rows.map(r=><details key={r.source.id}><summary>{r.reference} · {r.issues.map(human).join(', ')}</summary>
      {r.sellerCents!=null&&r.buyerCents!=null&&<p>Seller {showCents(r.sellerCents)} · Buyer {showCents(r.buyerCents)} · Difference {showCents(BigInt(r.sellerCents)-BigInt(r.buyerCents))}</p>}
      <ResultFacts result={{source:r.source,peer:r.peer}}/></details>)}</>}</GroupReviewPanel>;
}
