import React from 'react';
import {GroupReviewPanel} from './GroupReviewPanel.jsx';
import {GroupTable} from './GroupTables.jsx';
import {showCents} from './lib/inventory-money.mjs';
export function AmountSection({title,rows,total}){
  return <section><h4>{title} · {showCents(total)}</h4>
    {rows.length>0&&<GroupTable title={title} rows={rows} columns={[['code','Code'],['label','Account'],['amountCents','Amount']]}/>}</section>;
}
export function BalanceStatement({statement:s}){
  return <><AmountSection title="Assets" rows={s.assets} total={s.assetsCents}/>
    <AmountSection title="Liabilities" rows={s.liabilities} total={s.liabilitiesCents}/>
    <AmountSection title="Equity before current earnings" rows={s.equity} total={s.equityBeforeEarningsCents}/>
    <p>Current earnings {showCents(s.currentEarningsCents)} · Total equity {showCents(s.equityCents)}</p>
    <p>Assets less liabilities and equity · {showCents(s.differenceCents)}</p></>;
}
export default function GroupBalanceSheet({detail}){
  return <GroupReviewPanel detail={detail} action="prepare_group_balance_sheet" title="Group balance sheet">{e=><BalanceStatement statement={e.result.statement}/>}</GroupReviewPanel>;
}
