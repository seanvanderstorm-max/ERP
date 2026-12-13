import React from 'react';
import {showCents} from './lib/inventory-money.mjs';

export default function CashFloorReport({plan}){
  const policy=plan.liquidity;
  if(!policy)return null;
  const floor=BigInt(policy.floorCents);
  const breaches=policy.weeks.filter(w=>BigInt(w.shortfallCents)>0n);
  const low=plan.weeks.reduce((a,b)=>BigInt(a.endingCents)<=BigInt(b.endingCents)?a:b);
  return <section aria-label="Cash floor outlook"><h3>Cash floor outlook</h3>
    <p>Minimum balance {showCents(floor)} · Lowest projected balance {showCents(low.endingCents)} in the week of {low.startOn}</p>
    {policy.firstBreach?<><p>First projected shortfall · Week of {policy.firstBreach.startOn} · {showCents(policy.firstBreach.shortfallCents)} below the floor</p>
      <details><summary>Weeks below the minimum</summary><dl className="cash-values">{breaches.map(w=><React.Fragment key={w.startOn}>
        <dt>{w.startOn}</dt><dd>{showCents(w.shortfallCents)} short</dd></React.Fragment>)}</dl></details></>:<p>All 13 projected closing balances meet the floor.</p>}
  </section>;
}
