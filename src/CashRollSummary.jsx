import React from 'react';
import {showCents} from './lib/inventory-money.mjs';

export default function CashRollSummary({history}){
  const creation=history[0];
  if(creation?.action!=='roll_forecast_week')return null;
  const r=creation.result;
  return <section aria-label="Cash roll-forward"><h3>Cash roll-forward</h3>
    <p>Observed opening cash {showCents(r.openingCents)} · {r.futureCarried.length} future items · {r.outstandingCarried.length} confirmed unpaid</p>
    <details><summary>Elapsed items excluded from cash ({r.unconfirmedElapsed.length})</summary>
      {r.unconfirmedElapsed.length?<ul>{r.unconfirmedElapsed.map(row=><li key={row.id}>{row.label} · {row.date} · {showCents(row.amountCents)}</li>)}</ul>:<p>No elapsed items await confirmation.</p>}
    </details>
    {r.outstandingCarried.length>0&&<details><summary>Confirmed amounts carried forward</summary>
      <ul>{r.outstandingCarried.map(row=><li key={row.id}>{row.label} · {showCents(row.remainingCents)} of {showCents(row.amountCents)} · {row.followUpOn}</li>)}</ul></details>}
  </section>;
}
