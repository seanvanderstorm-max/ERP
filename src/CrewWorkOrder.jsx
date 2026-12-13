import React,{useEffect,useRef,useState} from 'react';
import {confirmDispatchScope} from './lib/service-dispatch.mjs';
import {verifyCrewWorkOrder,crewOrderFields} from './lib/crew-work-order.mjs';
import {renderFieldDocument} from './lib/print-field-document.mjs';

export default function CrewWorkOrder({job,ticket,ctx,api,onFailure,onReload,autoPrepare}){
  const [preview,setPreview]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[stale,setStale]=useState(false);
  const pending=useRef(null),printWindow=useRef(null);
  const path='/v1/jobs/'+encodeURIComponent(job.id)+'/service-tickets/'+encodeURIComponent(ticket.id)+'/work-order';
  async function prepare(printing){
    if(pending.current)return;
    let win;
    if(printing){
      printWindow.current?.close();win=window.open('about:blank','_blank');
      if(!win){setError('Allow the print window and try again.');return;}
      win.opener=null;printWindow.current=win;
    }
    const ctrl=new AbortController();pending.current=ctrl;setError('');setBusy(true);
    try{
      await confirmDispatchScope(api,ctx,ctrl.signal);
      const [currentJob,result]=await Promise.all([api.workspaceSearchRecord('jobs',job.id),
        api.request(path+(printing?'?expectedSha256='+encodeURIComponent(preview.sha256):''),{signal:ctrl.signal})]);
      if(currentJob?.id!==job.id||currentJob.branchId!==job.branchId||!ctx.branchIds.includes(currentJob.branchId))
        throw Error('Reopen the job to review its work order.');
      const verified=await verifyCrewWorkOrder(result,currentJob,ticket);
      await confirmDispatchScope(api,ctx,ctrl.signal);
      if(ctrl.signal.aborted)return;
      if(printing){
        if(verified.sha256!==preview.sha256){const ex=Error('The work order changed.');ex.status=409;throw ex;}
        if(win.closed)throw Error('The print window closed. Open it again to print.');
        renderFieldDocument(win.document,'Crew work order',crewOrderFields(verified.workOrder));
        win.addEventListener('afterprint',()=>win.close(),{once:true});win.focus();win.print();
      }else{setPreview(verified);setStale(false);}
    }catch(e){
      win?.close();
      if(!ctrl.signal.aborted){
        setError(e.status===409?'The work order changed or this ticket is no longer open. Refresh the work order before printing.':e.message);
        if([401,403,404,409].includes(e.status))setPreview(null);
        if(e.status===409)setStale(true);
        if([401,403].includes(e.status))onFailure(e);
      }
    }finally{if(pending.current===ctrl){pending.current=null;setBusy(false);}}
  }
  useEffect(()=>{
    if(autoPrepare)void prepare(false);
    return()=>{pending.current?.abort();pending.current=null;printWindow.current?.close();printWindow.current=null;};
  },[api,path,ticket.latestSha256,autoPrepare]);
  return <section aria-label="Crew work order"><h4>Crew work order</h4>
    <button type="button" className="button secondary" disabled={busy} onClick={()=>{if(stale)onReload();else void prepare(false);}}>
      {stale||preview?'Refresh work order':'Prepare crew work order'}</button>
    {error&&<p role="alert">{error}</p>}{busy&&<p role="status">Checking the current work order…</p>}
    {preview&&<><dl>{crewOrderFields(preview.workOrder).map(([k,v])=><React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl>
      <p>Choose a printer or Save as PDF in the print dialog.</p>
      <button type="button" className="button primary" disabled={busy} onClick={()=>prepare(true)}>Print crew work order</button></>}
  </section>;
}
