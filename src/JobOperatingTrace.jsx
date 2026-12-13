import React,{useState} from 'react';
import {useSingleResult} from './useSingleResult.mjs';
import {showCents} from './lib/inventory-money.mjs';
import {availableOverviewWorkspaces} from './lib/workspace-overview.mjs';
function SaleDetail({api,onFailure,job}){
 const state=useSingleResult(api,'/v1/jobs/'+job.id+'/sales-trace',r=>{if(r.jobId!==job.id||r.financialEffect!=='none')throw Error('Job evidence could not be verified.');return [r];},onFailure),r=state.items[0];
 if(!r)return <p role="status">{state.error||'Loading job evidence…'} {state.error&&<button type="button" onClick={state.retry}>Retry job evidence</button>}</p>;
 return <>{r.rehearsal&&<p>Contract source · synthetic execution</p>}{!r.stages.length&&<p>No accepted contract conversion is linked to this job.</p>}
 <ol>{r.stages.map(s=><li key={s.stage}>{s.stage} · {s.id}{s.edition&&' · Edition '+s.edition}</li>)}</ol>
 {!r.invoices.length&&<p>No accepted invoice is linked to this job.</p>}{r.invoices.map(({invoice,totals,allocations})=><section key={invoice.id}><h4>{invoice.reference} · {invoice.state}</h4><p>Invoice edition {invoice.versionId} · Allocated {showCents(totals.reservedCents)} · Remaining {showCents(totals.remainingCents)}</p>
 <ul>{allocations.map(a=><li key={a.applicationVersionId+'-'+a.invoiceVersionId}>{a.fundingKind} · {a.receiptReference??a.applicationReference} · {showCents(a.amountCents)} · Application {a.applicationVersionId} · Funding {a.fundingVersionId}{(!a.isCurrentInvoiceVersion||!a.isCurrentFundingVersion)&&' · Earlier source edition'}</li>)}</ul></section>)}</>;
}
export default function JobOperatingTrace({api,onFailure,job,ctx}){
 const [open,set]=useState(false),enabled=availableOverviewWorkspaces(ctx.grants).some(w=>w.page==='Financial foundation');
 if(!enabled||!['cash:read','ar-shadow:read','billing:read','leads:read','contracts:read','deliveries:read','proposals:read','estimates:read','inspections:read','properties:read','customers:read'].every(g=>ctx.grants.includes(g)))return null;
 return <details onToggle={e=>set(e.currentTarget.open)}><summary>Lead to collection evidence</summary>{open&&<SaleDetail {...{api,onFailure,job}}/>}</details>;
}