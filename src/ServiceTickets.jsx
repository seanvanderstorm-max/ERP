import React,{useEffect,useRef,useState} from 'react';
import {localCalendarDay} from './lib/workspace-overview.mjs';
import {displayMiles,isMileageField,mileageLabel,ticketEntryInputs,ticketEntryUnits} from './lib/service-mileage.mjs';
import CrewWorkOrder from './CrewWorkOrder.jsx';
import ServiceBilling from './ServiceBilling.jsx';
import {canReadServiceBilling} from './lib/service-billing.mjs';
import {sameReviewScope} from './lib/claim-contract-review.mjs';
import {checkTicket,checkTicketEvent,checkTicketHistory,currentTicketPriority,ticketReferences,ticketValues} from './lib/service-tickets.mjs';

const readable=value=>String(value).replaceAll('_',' ');
function entryLabel(event,forms){
  const form=forms.find(f=>f.kind===event.kind);
  const label=form?.fields.find(f=>['text','choice','date'].includes(f.type)&&event.values[f.key]);
  return '#'+event.revision+' · '+(form?.title??readable(event.kind))+(label?' · '+event.values[label.key]:'');
}
export function TicketField({field,value,onChange,history,forms}){
  const props={value:value??'',required:field.required,onChange:e=>onChange(e.target.value)};
  let input;
  if(field.type==='choice'||field.type==='event-reference'){
    const options=field.type==='choice'?field.options.map(o=>[o,readable(o)]):
      ticketReferences(field,history).map(e=>[e.id,entryLabel(e,forms)]);
    input=<select {...props} aria-label={field.label}><option value="">Choose an option</option>{options.map(([v,label])=><option key={v} value={v}>{label}</option>)}</select>;
  }else if(field.type==='textarea')input=<textarea {...props} maxLength={field.max}/>;
  else if(field.type==='time')input=<input {...props} type="time" step="60"/>;
  else if(isMileageField(field.key))input=<input {...props} inputMode="decimal" placeholder="0.0"/>;
  else if(field.type==='integer')input=<input {...props} type="number" min={field.min} max={field.max} step="1"/>;
  else if(field.type==='date')input=<input {...props} type="date" max={field.datePolicy==='observed'?localCalendarDay():undefined}/>;
  else input=<input {...props} maxLength={field.max}/>;
  return <label>{mileageLabel(field)}{input}</label>;
}
function TicketForm({definition,forms,ticket,history,job,ctx,api,path,recovery,hasEarlier,loadingEarlier,loadEarlier,onPendingChange,onSaved,onCancel,onRefresh,onFailure}){
  const [values,setValues]=useState(()=>ticketEntryInputs(recovery?.payload.values??{})),[busy,setBusy]=useState(false),[error,setError]=useState(''),[uncertain,setUncertain]=useState(Boolean(recovery)),[conflict,setConflict]=useState(false);
  const pending=useRef(recovery??null),mounted=useRef(false),inFlight=useRef(false);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  async function submit(e){
    e.preventDefault();if(inFlight.current)return;
    inFlight.current=true;setBusy(true);setError('');
    try{
      if(!pending.current){
        const fields=ticketValues(definition,ticketEntryUnits(values));
        const payload=ticket?{expectedRevision:ticket.revision,expectedSha256:ticket.latestSha256,values:fields}:{jobRevision:job.revision,values:fields};
        pending.current=api.retainServiceWrite(ctx,job.id,ticket?.id??null,definition.kind,payload,ticket?.number);
        onPendingChange();
      }
      if(!sameReviewScope(ctx,await api.session())){const ex=new Error('Workspace permissions changed. Reopen the job.');ex.status=403;throw ex;}
      if(!mounted.current)return;
      const cmd=pending.current;
      const result=await api.mutate(ticket?path+'/'+ticket.id+'/observations/'+encodeURIComponent(definition.kind):path,
        {payload:cmd.payload,headers:{'idempotency-key':cmd.key}});
      const saved=await checkTicket(result.ticket,job);
      await checkTicketEvent(result.event,job.id,saved.id);
      if((ticket&&saved.id!==ticket.id)||result.event?.kind!==definition.kind||result.event?.ticketId!==saved.id||
        result.event?.revision!==(cmd.payload.expectedRevision??0)+1||result.event.previousSha256!==(cmd.payload.expectedSha256??null)||
        saved.revision<result.event.revision||result.event.actor!==ctx.subject)throw Error('The service ticket receipt could not be confirmed.');
      if(mounted.current){api.finishServiceWrite(cmd);pending.current=null;onSaved(saved.id);}
    }catch(e){
      if(mounted.current){
        setError(e.message);setConflict(e.status===409);
        const retry=Boolean(pending.current)&&(!e.status||e.status>=500);
        setUncertain(retry);if(!retry){api.finishServiceWrite(pending.current);pending.current=null;onPendingChange();}
        if([401,403].includes(e.status))onFailure(e);
      }
    }finally{inFlight.current=false;if(mounted.current)setBusy(false);}
  }
  return <form onSubmit={submit} className="protected-form" aria-label={definition.title}>
    <fieldset disabled={busy||uncertain||conflict}>{definition.fields.map(field=><TicketField key={field.key} {...{field,history,forms}}
      value={values[field.key]} onChange={v=>setValues(old=>({...old,[field.key]:v}))}/>)}
      {hasEarlier&&definition.fields.some(f=>f.type==='event-reference')&&<div>
        <p>Earlier ticket entries may also be available to reference.</p>
        <button className="button secondary" type="button" disabled={loadingEarlier} onClick={loadEarlier}>Load earlier reference choices</button>
      </div>}</fieldset>
    {error&&<p role="alert">{error}</p>}
    {uncertain&&<p role="status">Retry this save to confirm it. After a full page reload, check the ticket list and latest history before entering it again.</p>}
    <div className="protected-actions">
      <button className="button primary" disabled={busy||conflict}>{busy?'Saving…':uncertain?'Retry ticket save':ticket?'Record action':'Save service ticket'}</button>
      {conflict&&<button type="button" className="button secondary" onClick={onRefresh}>Refresh and review ticket</button>}
      <button type="button" className="button secondary" disabled={busy||uncertain} onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}
function History({events,forms}){
  return <section><h4>Ticket history</h4><ol>{events.map(event=>{
    const definition=forms.find(f=>f.kind===event.kind);
    return <li key={event.id}><strong>{definition?.title??readable(event.kind)} · Revision {event.revision}</strong>
      <p>{new Date(event.createdAt).toLocaleString()}</p>
      <dl>{(definition?.fields??[]).filter(f=>Object.hasOwn(event.values,f.key)).map(f=>{
        const value=event.values[f.key],ref=f.type==='event-reference'&&events.find(e=>e.id===value);
        const display=f.type==='event-reference'?(ref?entryLabel(ref,forms):'Earlier ticket entry'):f.type==='choice'?readable(value):String(value);
        return <React.Fragment key={f.key}><dt>{mileageLabel(f)}</dt><dd>{isMileageField(f.key)?displayMiles(value):display}</dd></React.Fragment>;
      })}</dl>
      {event.summary&&<p>{event.summary}</p>}
    </li>;
  })}</ol></section>;
}

export function TicketWorkspace({job,ctx,api,onFailure,onRefreshJob,initialTicketId='',onBackToDispatch}){
  const path='/v1/jobs/'+encodeURIComponent(job.id)+'/service-tickets';
  const [mode,setMode]=useState('list'),[selected,setSelected]=useState(initialTicketId),[cursors,setCursors]=useState([null]),[version,setVersion]=useState(0);
  const [data,setData]=useState(null),[action,setAction]=useState(''),[error,setError]=useState(''),[more,setMore]=useState(false);
  const [recoveryKey,setRecoveryKey]=useState(''),[,setPendingVersion]=useState(0);
  const [prepareOrder,setPrepareOrder]=useState('');
  const request=useRef(0),failure=useRef(onFailure);failure.current=onFailure;
  const cursor=cursors.at(-1);
  function handle(e){setError(e.message);if([401,403].includes(e.status))failure.current(e);}
  useEffect(()=>{
    const n=++request.current,ctrl=new AbortController();
    setData(null);setError('');setMore(false);setAction('');
    async function read(){
      let list=null,detail=null,history=null;
      if(selected){
        [detail,history]=await Promise.all([api.request(path+'/'+selected,{signal:ctrl.signal}),api.request(path+'/'+selected+'/history',{signal:ctrl.signal})]);
        await checkTicket(detail.ticket,job);if(detail.ticket.id!==selected||!Array.isArray(detail.allForms))throw Error('The selected service ticket changed.');
        await checkTicketHistory(history,detail.ticket);
      }else{
        list=await api.request(path+(cursor?'?beforeNumber='+cursor:''),{signal:ctrl.signal});
        if(!Array.isArray(list.forms)||!Array.isArray(list.items)||
          (list.nextBeforeNumber!==null&&(!list.items.length||list.nextBeforeNumber!==list.items.at(-1).number)))throw Error('The service ticket list could not be verified.');
        await Promise.all(list.items.map(t=>checkTicket(t,job)));
      }
      if(request.current===n)setData({list,detail,history});
    }
    read().catch(e=>{if(request.current===n)handle(e);});
    return()=>{request.current++;ctrl.abort();};
  },[api,path,cursor,selected,version,job]);
  async function earlier(){
    if(more||!data?.history.nextBeforeRevision)return;
    const n=request.current;setMore(true);setError('');
    try{
      const result=await api.request(path+'/'+selected+'/history?beforeRevision='+data.history.nextBeforeRevision);
      await checkTicketHistory(result,data.detail.ticket,data.history.items.at(-1));
      if(request.current===n)setData({...data,history:{...result,items:[...data.history.items,...result.items]}});
    }catch(e){if(request.current===n)handle(e);}finally{if(request.current===n)setMore(false);}
  }
  function open(id,refreshOrder=false){setPrepareOrder(refreshOrder?id:'');setRecoveryKey('');setMode('list');setSelected(id);setVersion(v=>v+1);}
  const write=ctx.grants.includes('jobs:update')&&job.state!=='archived';
  const ticket=data?.detail?.ticket,forms=data?.detail?.allForms??data?.list?.forms??[],events=data?.history?.items??[];
  const pendingSaves=api.pendingServiceWrites(ctx,job.id),recovery=pendingSaves.find(s=>s.key===recoveryKey);
  const targetPending=pendingSaves.some(s=>s.ticketId===(ticket?.id??null));
  const available=(data?.detail?.forms??[]).filter(f=>f.kind!=='intake');
  const groups=new Map();
  for(const f of available){const label=f.group??'Other actions';if(!groups.has(label))groups.set(label,[]);groups.get(label).push(f);}
  const form=recovery?forms.find(f=>f.kind===recovery.kind):mode==='new'?forms.find(f=>f.kind==='intake'):available.find(f=>f.kind===action);
  function recover(s){
    if((s.ticketId??'')!==selected)setData(null);
    setSelected(s.ticketId??'');setMode(s.ticketId?'list':'new');setAction('');setRecoveryKey(s.key);
  }
  return <div>
    {error&&<div className="protected-notice" role="alert">{error} <button type="button" className="button secondary" onClick={()=>setVersion(v=>v+1)}>Refresh tickets</button></div>}
    {!data?(!error&&<p role="status">Loading service tickets…</p>):<>
      {ctx.grants.includes('jobs:update')&&!form&&pendingSaves.map(s=><div className="protected-notice" key={s.key}>
        <p>{s.ticketNumber?'Ticket #'+s.ticketNumber:s.payload.values.subject} · {forms.find(f=>f.kind===s.kind)?.title??readable(s.kind)} is awaiting confirmation.</p>
        <button className="button secondary" type="button" onClick={()=>recover(s)}>Recover pending save</button>
      </div>)}
      {ticket?<>{!onBackToDispatch&&<button type="button" className="text-button" onClick={()=>open('')}>Back to service tickets</button>}
        <h3>{ticket.intake.values.subject}</h3><p>Ticket #{ticket.number} · {readable(ticket.status)} · Revision {ticket.revision}</p>
        <p>Current priority · {currentTicketPriority(ticket)}</p>
        {ctx.grants.includes('properties:read')&&ticket.status==='open'&&job.state!=='archived'&&<CrewWorkOrder
          {...{job,ticket,ctx,api,onFailure}} autoPrepare={prepareOrder===ticket.id} onReload={()=>open(ticket.id,true)}/>}
        {canReadServiceBilling(ctx,job)&&<ServiceBilling key={ticket.id} {...{api,ctx,job,ticket,onFailure}}/>}
        {write&&available.length>0&&<label>Ticket action<select aria-label="Ticket action" disabled={targetPending} value={action} onChange={e=>setAction(e.target.value)}>
          <option value="">Choose an action</option>{Array.from(groups,([label,actions])=><optgroup key={label} label={label}>
            {actions.map(f=><option key={f.kind} value={f.kind}>{f.title}</option>)}</optgroup>)}</select></label>}
      </>:mode==='new'?<h3>New service ticket</h3>:<>
        {write&&<button type="button" disabled={targetPending} className="button primary" onClick={()=>setMode('new')}>New service ticket</button>}
        {data.list.items.length?<div className="protected-records">{data.list.items.map(t=><article key={t.id}><div><strong>{t.intake.values.subject}</strong>
          <p>Ticket #{t.number} · {readable(t.status)} · Current priority · {currentTicketPriority(t)}</p></div>
          <button type="button" className="button secondary" onClick={()=>open(t.id)}>Open ticket</button></article>)}</div>:<p>No service tickets for this job.</p>}
        {(cursor||data.list.nextBeforeNumber)&&<nav className="protected-actions" aria-label="Ticket pages">
          <button className="button secondary" disabled={!cursor} onClick={()=>setCursors(cursors.slice(0,-1))}>Previous tickets</button>
          <button className="button secondary" disabled={!data.list.nextBeforeNumber} onClick={()=>setCursors([...cursors,data.list.nextBeforeNumber])}>Next tickets</button>
        </nav>}
      </>}
      {(write||recovery&&ctx.grants.includes('jobs:update'))&&form&&<TicketForm key={form.kind+recoveryKey} definition={form} history={events}
        {...{forms,ticket,job,ctx,api,path,onFailure,recovery}} hasEarlier={Boolean(data.history?.nextBeforeRevision)} loadingEarlier={more} loadEarlier={earlier}
        onPendingChange={()=>setPendingVersion(v=>v+1)} onSaved={id=>{setCursors([null]);open(id);}}
        onRefresh={()=>{if(ticket)open(ticket.id);else onRefreshJob();}} onCancel={()=>{setAction('');setMode('list');setRecoveryKey('');}}/>}
      {ticket&&<><History events={events} forms={forms}/>{data.history.nextBeforeRevision&&<button type="button" className="button secondary" disabled={more} onClick={earlier}>Load earlier entries</button>}</>}
    </>}
  </div>;
}
export default function ServiceTickets(props){
  const [opened,setOpened]=useState(false);
  return <details className="protected-form" onToggle={e=>{if(e.currentTarget.open)setOpened(true);}}><summary>Service tickets</summary>
    {opened&&<TicketWorkspace {...props}/>}</details>;
}
