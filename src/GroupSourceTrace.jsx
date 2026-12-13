import React from 'react';
import {GroupReviewPanel} from './GroupReviewPanel.jsx';
import {GroupValue,human} from './GroupReportingFields.jsx';
import {showCents} from './lib/inventory-money.mjs';
export default function GroupSourceTrace({detail}){
  return <GroupReviewPanel detail={detail} action="trace_group_account" title="Account source trace">{e=>{
    const t=e.result.trace;
    return <><p>{t.code} · {t.label} · Net debit {showCents(t.netDebitCents)}</p>
      {t.entries.map((entry,i)=><details key={i}><summary>{human(entry.layer)} · Debit {showCents(entry.debitCents)} · Credit {showCents(entry.creditCents)}</summary>
        <GroupValue name="entry" value={entry}/></details>)}
      <details><summary>Retained source editions</summary><GroupValue name="editions" value={t.sourceEditions}/></details></>;
  }}</GroupReviewPanel>;
}
