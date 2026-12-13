import React,{useEffect,useRef,useState} from 'react';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
import {checkedOperation} from './InventoryOperationSource.jsx';
import {showCents} from './lib/inventory-money.mjs';

function failure(error,onFailure,setError){
  setError(error.message);
  if(error.status===401||error.status===403)onFailure?.(error);
}

function Ticket({api,onFailure,job,branch,field,value,onChange}){
  const base='/v1/jobs/'+job+'/service-tickets';
  const page=useInventoryPage(api,base,r=>({items:r.items,next:r.nextBeforeNumber}),onFailure,'beforeNumber');
  const controller=useRef(null),[selected,setSelected]=useState(''),[error,setError]=useState('');
  useEffect(()=>()=>controller.current?.abort(),[]);
  async function choose(id){
    controller.current?.abort();setSelected(id);setError('');onChange({[field.key]:null,serviceCost:undefined});
    if(!id)return;
    const request=new AbortController();controller.current=request;
    try{
      const r=await api.request(base+'/'+id+'/commercial/position',{signal:request.signal});
      if(r.ticketId!==id||r.jobId!==job||r.branchId!==branch||!/^[a-f0-9]{64}$/.test(r.positionSha256))throw Error('The ticket billing position could not be verified.');
      if(!request.signal.aborted)onChange({[field.key]:{id,positionSha256:r.positionSha256},serviceCost:undefined});
    }catch(e){if(!request.signal.aborted)failure(e,onFailure,setError);}
  }
  return <div><label>{field.label}<select required aria-label={field.label} value={value?.id??selected} onChange={e=>choose(e.target.value)}>
    <option value="">Select a service ticket</option>{page.items.map(t=><option key={t.id} value={t.id}>Ticket {t.number} · {t.intake?.values?.summary??t.status}</option>)}</select></label>
    <PageControls page={page} label="Load more service tickets"/>
    {error&&<p role="alert">{error} <button type="button" className="text-button" onClick={()=>choose(selected)}>Retry ticket position</button></p>}</div>;
}
function Actual({api,onFailure,job,field,ticket,value,onChange}){
  const path='/v1/jobs/'+job+'/service-tickets/'+ticket.id+'/commercial/position/sources?category=actual&expectedPositionSha256='+ticket.positionSha256;
  const page=useInventoryPage(api,path,r=>{
    if(r.positionSha256!==ticket.positionSha256)throw Error('The service billing position changed. Choose the ticket again.');
    return r.items;
  },onFailure);
  return <div><label>{field.label}<select aria-label={field.label} required value={value===null?'none':value?.id??''} onChange={e=>{
    const selected=e.target.value,source=page.items.find(r=>r.id===selected);
    onChange({[field.key]:selected==='none'?null:source?{id:source.id,sha256:source.sha256}:undefined});
  }}><option value="">Review existing service costs</option><option value="none">No overlapping service cost</option>
    {page.items.map(s=><option key={s.id} value={s.id}>{s.title} · {showCents(s.amountCents)} · Edition {s.revision}</option>)}</select></label>
    <PageControls page={page} label="Load more service costs"/></div>;
}
function EquipmentLine({api,onFailure,base,branch,handoff,field,value,onChange}){
  const [lines,setLines]=useState([]),[error,setError]=useState(''),[retry,setRetry]=useState(0);
  useEffect(()=>{
    const request=new AbortController();setLines([]);setError('');
    api.request(base+'/'+handoff.recordId,{signal:request.signal}).then(async r=>{
      const e=await checkedOperation(r.latest,branch);
      if(e.sha256!==handoff.sha256||e.recordId!==handoff.recordId||e.operation!=='prepare_equipment_job_handoff'||e.status!=='delivered'||!Array.isArray(e.result.lines))throw Error('Select the current reviewed equipment handoff.');
      if(!request.signal.aborted)setLines(e.result.lines);
    }).catch(e=>{if(!request.signal.aborted)failure(e,onFailure,setError);});
    return ()=>request.abort();
  },[api,base,branch,handoff,retry]);
  return <div><label>{field.label}<select aria-label={field.label} required value={value?.recordId??''} onChange={e=>onChange({[field.key]:lines.find(l=>l.source.recordId===e.target.value)?.source??null})}>
    <option value="">Select a handoff line</option>{lines.map(l=><option key={l.source.recordId} value={l.source.recordId}>{l.kind.replaceAll('_',' ')} · {l.effectiveDate} · {showCents(String(BigInt(l.externalCents)+BigInt(l.internalCents)))}</option>)}</select></label>
    {error&&<p role="alert">{error} <button type="button" className="text-button" onClick={()=>setRetry(n=>n+1)}>Retry equipment lines</button></p>}</div>;
}
export default function ServiceCostFields({form,field,...props}){
  const job=form.jobId?.id;
  if(field.type==='service_profit_ticket')return job?<Ticket key={job} {...props} {...{job,field}}/>:<p>Choose a service job to see its tickets.</p>;
  if(field.type==='service_cost')return job&&form.ticket?<Actual key={form.ticket.positionSha256} {...props} {...{job,field,ticket:form.ticket}}/>:<p>Choose a ticket to review existing service costs.</p>;
  return form.handoff?<EquipmentLine key={form.handoff.sha256} {...props} {...{field,handoff:form.handoff}}/>:<p>Choose the reviewed equipment packet to see its lines.</p>;
}
