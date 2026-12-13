import React from 'react';
import {showCents} from './lib/inventory-money.mjs';
const money=value=>value==null?'Awaiting supporting records':showCents(value);
export default function JobCostTrace({entry}){
 const t=entry.trace;
 return <section className="card padded" aria-label="Supporting job cost records"><h3>Supporting job cost records</h3><p>{entry.title} · {entry.cutoff}</p>
 {t?<><p>Original estimate {money(t.originalCents)} · Approved budget changes {money(t.changeCents)} · Reviewed budget {money(entry.budgetCents)}</p>
 <p>Estimate edition {entry.budgetSource.estimateVersionId} · Variance review {entry.budgetSource.versionId}</p>
 <ul>{t.changes.map(r=><li key={r.id}>{r.title} · {r.date} · {money(r.amountCents)} · Edition {r.versionId}</li>)}</ul></>:<p>No single accepted budget supports this date.</p>}
 {t&&<section><h4>Uncommitted material allowances</h4><ul>{t.materialAllowances.rows.map(r=><li key={r.code}>{r.label} · Budget {money(r.budgetCents)} · Ordered {money(r.committedCents)} · Remaining {money(r.remainingCents)}</li>)}</ul>{t.materialAllowances.unmapped.map((x,i)=><p key={i}>No assigned allowance · {x.order} · {x.line} · {money(x.amountCents)}</p>)}</section>}
 {t&&<section><h4>Estimated and reviewed labor hours</h4><p>Estimated hours {t.laborHours.estimated??'unavailable'} · Reviewed labor allocation hours {t.laborHours.reviewed??'unavailable'}</p><p>{t.laborHours.pending} unapproved labor allocations · {t.laborHours.otherUnits} estimate lines in other units</p></section>}
 {t&&<section><h4>Supplement effect on estimated margin</h4>{t.supplementMargin?<><p>Signed supplement price changes {money(t.supplementMargin.supplementCents)} · Signed contract price {money(t.supplementMargin.signedPriceCents)}</p><p>Estimated final cost {money(t.supplementMargin.forecastCostCents)} · Estimated final margin {money(t.supplementMargin.marginCents)}</p><p>Price edition {t.supplementMargin.priceRevision} · Forecast edition {t.supplementMargin.forecastRevision}</p></>:<p>A signed price review and cost forecast with claim access are needed for this cutoff.</p>}</section>}
 {t&&<section><h4>Costs before the next collection</h4><p>{t.cashCostTiming.next?'Expected '+t.cashCostTiming.next.day+' · '+money(t.cashCostTiming.next.cents)+' still promised':t.cashCostTiming.scope==='restricted'?'Collection access required':'No future promise supported at this cutoff'}</p><p>Cash assumption uses recorded promises and remaining balances. Incurring a cost does not establish a payment date.</p><ul>{t.cashCostTiming.costs.map(s=><li key={s.id}>{s.date} · {s.reference} · {money(s.cents)}{s.unmatched?' · No matched purchase order':''}</li>)}</ul></section>}
 <p>Recognized cost {money(entry.actualCents)}{entry.actualSource&&' · Worksheet '+entry.actualSource.id+' revision '+entry.actualSource.revision}</p>
 <p>Over / (under) budget {money(entry.varianceCents)}</p>
 </section>;
}