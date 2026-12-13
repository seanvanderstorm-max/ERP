import React,{useCallback,useState} from 'react';
import ServiceBillingPosition from './ServiceBillingPosition.jsx';
import {ReportPages,ReportSize,useRoofReport} from './RoofReportControls.jsx';
import {billingDollars} from './lib/service-billing.mjs';
import {billingFlags} from './lib/service-position.mjs';
import {checkBillingQueue} from './lib/service-billing-queue.mjs';

export default function ServiceBillingQueue({api,ctx,onFailure,onBack}){
  const [filter,setFilter]=useState('all'),[status,setStatus]=useState('all'),[limit,setLimit]=useState(25);
  const [selected,setSelected]=useState(null),[cursors,setCursors]=useState([null]);
  const cursor=cursors.at(-1),params=new URLSearchParams({filter,status,limit:String(limit)});
  if(cursor)params.set('cursor',cursor);
  const verify=useCallback(page=>checkBillingQueue(page,ctx,{filter,status,cursor,limit}),[ctx,filter,status,cursor,limit]);
  const {page,error,refresh}=useRoofReport(api,ctx,selected?null:'/v1/service-commercial-queue?'+params,verify,onFailure);
  function change(setter,value){setCursors([null]);setter(value);}
  if(selected)return <section className="card padded"><button type="button" className="text-button" onClick={()=>setSelected(null)}>Back to billing queue</button>
    <h2>{selected.subject}</h2><p>{selected.jobNumber} · Ticket #{selected.ticketNumber}</p>
    <ServiceBillingPosition {...{api,ctx,onFailure}} jobId={selected.jobId} ticketId={selected.ticketId} branchId={selected.branchId}/></section>;
  return <section className="card padded" aria-label="Service billing queue">
    <div className="section-head"><h2>Service billing queue</h2><button type="button" className="text-button" onClick={onBack}>Back to jobs</button></div>
    <div className="protected-actions"><label>Billing status<select aria-label="Billing status" value={filter} onChange={e=>change(setFilter,e.target.value)}>
      <option value="all">All billing statuses</option>{Object.entries(billingFlags).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <label>Ticket status<select aria-label="Ticket status" value={status} onChange={e=>change(setStatus,e.target.value)}>
        <option value="all">Open and closed tickets</option><option value="open">Open tickets</option><option value="closed">Closed tickets</option></select></label>
      <ReportSize label="Tickets per page" value={limit} onChange={value=>change(setLimit,value)}/>
      <button type="button" className="button secondary" onClick={()=>{setCursors([null]);refresh();}}>Refresh billing queue</button></div>
    {error?<p role="alert">{error}</p>:!page?<p role="status">Loading service billing queue…</p>:page.items.length?
      <div className="protected-records">{page.items.map(row=><article key={row.ticketId}><div><strong>{row.subject}</strong>
        <p>{row.jobNumber} · Ticket #{row.ticketNumber} · {row.status==='open'?'Open':'Closed'}</p>
        <p>Actual cost {billingDollars(row.totals.actualCents)} · Customer charges {billingDollars(row.totals.chargeCents)}</p>
        {row.flags.length>0&&<p>{row.flags.map(flag=>billingFlags[flag]).join(' · ')}</p>}</div>
        <button type="button" className="button secondary" onClick={()=>setSelected(row)}>Open billing reconciliation</button></article>)}</div>:
      <p>No service tickets match these billing filters.</p>}
    <ReportPages name="billing queue" {...{cursors,setCursors}} next={page?.nextCursor}/>
  </section>;
}
