import React, {useEffect, useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';

const roles = {carrier:'Carrier', homeowner:'Homeowner', other:'Other payer'};
const stages = {
  unknown:'Unknown', reported_received:'Reported received', reported_held:'Reported held',
  reported_deposited:'Reported deposited', reported_available:'Reported available', reported_reconciled:'Reported reconciled',
};
const buckets = [
  ['carrierCents','Carrier'], ['homeownerCents','Homeowner'], ['otherCents','Other payer'],
  ['unattributedCents','Payer unrecorded'], ['creditCents','Credit memos'],
];
const usd = cents => {
  const n=BigInt(cents);
  return '$'+(n/100n).toLocaleString('en-US')+'.'+String(n%100n).padStart(2,'0');
};

export const payerBlocked = payer => payer?.fundsStage==='unknown'||payer?.fundsStage==='reported_held';
export const payerLabel = payer => payer ? roles[payer.role]+' · '+payer.name+' · '+stages[payer.fundsStage] : 'Payer unrecorded';

export function PayerFields({payer,existing,onChange}){
  return <fieldset><legend>Who provided this payment?</legend>
    <label>Payer role<select aria-label="Payer role" value={payer?.role??''} onChange={e=>{
      const role=e.target.value;
      onChange(role?{role,name:payer?.name??'',fundsStage:payer?.fundsStage??'unknown'}:undefined);
    }}><option value="" disabled={existing}>Payer unrecorded</option>{Object.entries(roles).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
    {payer&&<>
      <label>Payer name<input aria-label="Payer name" required maxLength={200} value={payer.name} onChange={e=>onChange({...payer,name:e.target.value})}/></label>
      <label>Reported funds stage<select aria-label="Reported funds stage" value={payer.fundsStage} onChange={e=>onChange({...payer,fundsStage:e.target.value})}>
        {Object.entries(stages).map(([id,label])=><option key={id} value={id}>{label}</option>)}
      </select></label>
      {payerBlocked(payer)&&<p>Record the receipt evidence here. A reviewed funds stage is required before it can fund an application.</p>}
    </>}
  </fieldset>;
}

function validateSplit(result,invoice){
  const cents=v=>typeof v==='string'&&/^(0|[1-9]\d*)$/.test(v);
  if(result?.financialEffect!=='none'||result.bankClearanceVerified!==false||result.invoice?.id!==invoice.id||
    result.invoice?.customerId!==invoice.customerId||!cents(result.invoice.amountCents)||!Array.isArray(result.allocations)||
    ![...buckets.map(([key])=>key),'reservedCents','remainingCents'].every(key=>cents(result.totals?.[key]))||
    !result.allocations.every(row=>row&&cents(row.amountCents)&&typeof row.applicationReference==='string'&&
      (!row.payer||(Object.hasOwn(roles,row.payer.role)&&Object.hasOwn(stages,row.payer.fundsStage)&&typeof row.payer.name==='string')))){
    throw Error('The invoice payer breakdown could not be verified.');
  }
  return result;
}

function SplitDetails({api,ctx,invoice,onFailure}){
  const [result,setResult]=useState(null),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const controller=new AbortController(),signal=controller.signal;
    const verify=async()=>{
      const session=await api.session({signal});
      if(!sameReviewScope(session,ctx)||!session.grants.includes('cash:read'))throw Object.assign(Error('Your cash workspace access changed.'),{status:403});
    };
    setResult(null);setError('');
    (async()=>{
      await verify();
      const report=validateSplit(await api.request('/v1/cash-preparation/invoices/'+encodeURIComponent(invoice.id)+'/payer-split',{signal}),invoice);
      await verify();
      if(!signal.aborted)setResult(report);
    })().catch(e=>{
      if(signal.aborted)return;
      setError(e.status===403?'Current cash workspace access is required.':'The invoice payer breakdown could not be loaded.');
      if(e.status===401)onFailure?.(e);
    });
    return ()=>controller.abort();
  },[api,ctx,invoice,onFailure,attempt]);
  if(error)return <div role="alert">{error} <button type="button" className="text-button" onClick={()=>setAttempt(n=>n+1)}>Retry payer breakdown</button></div>;
  if(!result)return <p role="status">Loading invoice payer breakdown…</p>;
  const {invoice:source,totals,allocations}=result;
  return <>
    <p>Invoice {source.reference} · Customer responsible for payment · {source.customerName}</p>
    {source.state!=='accepted'&&<p>The invoice has a pending correction. Figures use its last accepted version.</p>}
    <dl className="protected-facts">
      {[['Invoice amount',source.amountCents],...buckets.map(([key,label])=>[label,totals[key]]),['Total reserved in preparation',totals.reservedCents],['Remaining preparation capacity',totals.remainingCents]].map(([label,value])=>
        <div key={label}><dt>{label}</dt><dd>{usd(value)}</dd></div>)}
    </dl>
    {allocations.length?<><h4>Accepted application evidence</h4><ul>{allocations.map(row=><li key={row.applicationId}>
      <strong>{usd(row.amountCents)} · {row.fundingKind==='credit'?'Credit memo':payerLabel(row.payer)}</strong>
      <div>Application {row.applicationReference}{row.receiptReference?' · Receipt '+row.receiptReference:''}</div>
      {row.applicationState!=='accepted'&&<p>Correction pending. The prior accepted amount remains reserved.</p>}
      {(!row.isCurrentInvoiceVersion||!row.isCurrentFundingVersion)&&<p>This application references an earlier source version.</p>}
    </li>)}</ul></>:<p>No accepted applications against this invoice.</p>}
    <p>Amounts show accepted preparation. Bank clearance and settlement require separate evidence. Pending supplements are excluded from these totals.</p>
  </>;
}

export function InvoicePayerBreakdown({api,ctx,invoices,onFailure}){
  const [id,setId]=useState('');
  const invoice=invoices.find(i=>i.id===id);
  return <section className="card padded" aria-label="Invoice payer breakdown"><h2>Invoice payer breakdown</h2>
    {invoices.length?<label>Invoice to review<select value={invoice?.id??''} onChange={e=>setId(e.target.value)}>
      <option value="">Choose an invoice</option>{invoices.map(i=><option key={i.id} value={i.id}>{i.reference}</option>)}
    </select></label>:<p>No retained invoices to review.</p>}
    {invoice&&<SplitDetails key={invoice.id} {...{api,ctx,invoice,onFailure}}/>}
  </section>;
}
