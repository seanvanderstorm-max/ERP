import React,{useState} from 'react';
import {useSingleResult} from './useSingleResult.mjs';
import {showCents} from './lib/inventory-money.mjs';
import {availableOverviewWorkspaces} from './lib/workspace-overview.mjs';
function Evidence({job,api,onFailure}){
 const state=useSingleResult(api,'/v1/jobs/'+job.id+'/supplier-trace',r=>{if(r.jobId!==job.id||r.scope!=='shadow_journals')throw Error('Supplier evidence could not be verified.');return [r];},onFailure),r=state.items[0];
 if(!r)return <p role="status">{state.error||'Loading supplier evidence…'} {state.error&&<button type="button" onClick={state.retry}>Retry supplier evidence</button>}</p>;
 return <><p>Shadow journal activity through {r.cutoff}. Bank clearance requires separate bank evidence.</p>{!r.rows.length&&<p>No recognized supplier bills for this job.</p>}
 {r.rows.map(({bill,poNumber,purchaseVersionId,receipts,sourceVersionId})=><section key={bill.journalId}><h4>{poNumber??'No linked purchase order'} · {bill.reference}</h4>
 <p>Purchase edition {purchaseVersionId??'unavailable'} · Cost source edition {sourceVersionId} · Bill edition {bill.payableVersionId}</p>
 <ul>{receipts.map(v=><li key={v.versionId}>Material receipt {v.id} · Edition {v.versionId}</li>)}</ul>
 <p>Bill {showCents(bill.billedCents)} · Payments applied {showCents(bill.paymentAppliedCents)} · Credits applied {showCents(bill.vendorCreditAppliedCents)} · Remaining {showCents(bill.remainingCents)}</p>
 <ul>{bill.allocations.map(a=><li key={a.journalId}>{a.fundingKind} · {showCents(a.amountCents)} · Funding {a.fundingId} · Application edition {a.disbursementVersionId}</li>)}</ul></section>)}</>;
}
export default function JobSupplierTrace({job,api,onFailure,ctx}){
 const [open,set]=useState(false);if(!availableOverviewWorkspaces(ctx.grants).some(w=>w.page==='Financial foundation')||!['supplier-statements:read','disbursement-shadow:read','disbursements:read','shadow:read','payables:read'].every(g=>ctx.grants.includes(g)))return null;
 return <details onToggle={e=>set(e.currentTarget.open)}><summary>Purchase to supplier settlement</summary>{open&&<Evidence {...{api,onFailure,job}}/>}</details>;
}