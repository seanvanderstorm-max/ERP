import React,{useState,useEffect} from 'react';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
import {handoffReportHash} from './lib/retained-report-hash.mjs';
import {showCents} from './lib/inventory-money.mjs';

export function AgreementEvidence({api,onFailure,base,field,value,onChange}){
  const type=field.type==='section_agreement'?'agreement':'delivery';
  const page=useInventoryPage(api,base+'/agreement-sources?kind='+type,r=>r.items,onFailure);
  return <div><label>{field.label}<select aria-label={field.label} required value={value?.eventId??''} onChange={e=>{
    const v=page.items.find(r=>r.eventId===e.target.value);
    onChange({[field.key]:v?{sectionId:v.sectionId,eventId:v.eventId,revision:v.revision,sha256:v.sha256}:null});
  }}><option value="">Select a source</option>{page.items.map(e=><option key={e.eventId} value={e.eventId}>{e.label}</option>)}</select></label>
    <PageControls page={page} label={'Load more '+(type==='agreement'?'maintenance agreements':'completed visits')}/></div>;
}
export function FundingChoice({api,onFailure,field,value,onChange}){
  const [application,setApplication]=useState(''),[funding,setFunding]=useState(null),[error,setError]=useState('');
  const page=useInventoryPage(api,'/v1/cash-preparation?kind=application',r=>({items:r.records.filter(p=>p.state==='accepted'&&p.data.fundingKind==='receipt'),next:r.nextCursor}),onFailure);
  useEffect(()=>{
    const c=new AbortController();setFunding(null);setError('');
    if(application)api.request('/v1/cash-preparation/'+application,{signal:c.signal}).then(async r=>{
      const s=r.effectiveRecord;
      if(r.state!=='accepted'||!s||s.id!==application||s.data.fundingKind!=='receipt'||!s.packet.calculation.ready)throw Error('Choose an accepted application funded by a customer receipt.');
      const sha256=await handoffReportHash(s);if(!c.signal.aborted)setFunding({s,sha256});
    }).catch(e=>{if(!c.signal.aborted){setError(e.message);if([401,403].includes(e.status))onFailure?.(e);}});
    return ()=>c.abort();
  },[api,application]);
  return <div><label>Customer receipt application<select required aria-label="Customer receipt application" value={application} onChange={e=>{setApplication(e.target.value);onChange({[field.key]:null});}}>
    <option value="">Select an accepted application</option>{page.items.map(a=><option key={a.id} value={a.id}>{a.data.reference} · {a.data.applicationDate}</option>)}</select></label>
    <PageControls page={page} label="Load more customer applications"/>
    {error&&<p role="alert">{error}</p>}{funding&&<label>{field.label}<select required aria-label={field.label} value={value?.invoiceId??''} onChange={e=>{
      const line=funding.s.data.allocations.find(l=>l.invoiceId===e.target.value);
      onChange({[field.key]:line?{id:application,revision:funding.s.revision,sha256:funding.sha256,invoiceId:line.invoiceId}:null});
    }}><option value="">Select an invoice allocation</option>{funding.s.data.allocations.map(l=><option key={l.invoiceId} value={l.invoiceId}>
      {funding.s.packet.invoices.find(i=>i.id===l.invoiceId)?.reference} · {showCents(l.amountCents)}</option>)}</select></label>}</div>;
}
