import ForecastJobBacktest from './ForecastJobBacktest.jsx';
import React from 'react';
import {useSingleResult} from './useSingleResult.mjs';
import {PageControls} from './InventoryChoices.jsx';
import {showCents} from './lib/inventory-money.mjs';
export default function ForecastInvoiceTrace({api,line,lines,history,onFailure,planId}){
 const id=line.source.id;
 const page=useSingleResult(api,'/v1/cash-forecasts/'+planId+'/receipts/'+line.id,r=>{
   if(r.invoice?.id!==id||r.financialEffect!=='none'||BigInt(r.invoice.amountCents)-BigInt(r.totals.reservedCents)!==BigInt(r.totals.remainingCents))throw Error('Invoice amounts do not reconcile.');
   return [r];
 },onFailure);
 const s=page.items[0];
 return <section aria-label="Invoice receipt trace"><h5>Invoice receipt trace</h5>
 <p>{line.payer??'Unassigned payer'} · Expected {showCents(line.amountCents)} on {line.date}</p>
 {s&&<><p>Invoice {s.invoice.reference} · Current invoice balance {showCents(s.totals.remainingCents)}</p>
 <p>{s.invoice.versionId===line.source.versionId?'Forecast uses the current invoice edition':'Invoice revised since forecast'} · Forecast edition {line.source.versionId}</p></>}
 {s?.settlement&&<section><h6>Payment against this forecast item</h6>{s.settlement.rows.filter(r=>r.id===line.id).map(r=><p key={r.id}>Applied since planning {showCents(r.matchedCents)} · Still expected {showCents(r.remainingCents)}</p>)}{s.settlement.matches.filter(m=>m.lineId===line.id).map(m=><p key={m.applicationId}>{m.date} · {m.reference} · {showCents(m.cents)}</p>)}{s.settlement.unresolvedCents!=='0'&&<p>Review unassigned payments or credits {showCents(s.settlement.unresolvedCents)}</p>}</section>}
 <ForecastJobBacktest {...{api,onFailure,history,planId}} jobId={line.source.jobId}/>
 <PageControls page={page} label="More invoice details"/></section>;
}