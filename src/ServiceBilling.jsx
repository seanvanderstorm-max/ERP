import React,{useEffect,useRef,useState} from 'react';
import ServiceBillingPosition from './ServiceBillingPosition.jsx';
import {TicketField} from './ServiceTickets.jsx';
import {confirmDispatchScope} from './lib/service-dispatch.mjs';
import {checkTicket,checkTicketHistory,ticketReferences} from './lib/service-tickets.mjs';
import {billingDollars,billingValues,checkBillingEvent,checkBillingHead,checkBillingHistory} from './lib/service-billing.mjs';

const readable=value=>String(value).replaceAll('_',' ');
function referenceLabel(event,forms){
  const form=forms.find(f=>f.kind===event.kind);
  const detail=form?.fields.find(f=>['text','date','choice'].includes(f.type)&&event.values[f.key]);
  return (event.ticketRevision?'Billing':'Field')+' #'+event.revision+' · '+(form?.title??readable(event.kind))+
    (detail?' · '+readable(event.values[detail.key]):'')+(event.amountCents===undefined?'':' · '+billingDollars(event.amountCents));
}
function BillingField({field,value,change,events,forms}){
  if(field.key.endsWith('Cents'))return <label>{field.label}<input inputMode="decimal" placeholder="0.00" required={field.required}
    value={value??''} onChange={e=>change(e.target.value)}/></label>;
  if(field.type==='event-reference')return <label>{field.label}<select aria-label={field.label} value={value??''} required={field.required}
    onChange={e=>change(e.target.value)}><option value="">Choose an entry</option>
    {ticketReferences(field,events).map(event=><option key={event.id} value={event.id}>{referenceLabel(event,forms)}</option>)}</select></label>;
  return <TicketField {...{field,value,forms}} history={events} onChange={change}/>;
}
function BillingDesk({api,ctx,job,ticket,onFailure}){
  const fieldPath='/v1/jobs/'+encodeURIComponent(job.id)+'/service-tickets/'+encodeURIComponent(ticket.id);
  const base=fieldPath+'/commercial',namespace='service-commercial/'+job.id;
  const [data,setData]=useState(null),[version,setVersion]=useState(0),[kind,setKind]=useState(''),[entries,setEntries]=useState({});
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [showPosition,setShowPosition]=useState(false);
  const generation=useRef(0),active=useRef(false),failure=useRef(onFailure);failure.current=onFailure;
  const current=n=>generation.current===n;
  function handle(e){setError(e.message);if([401,403].includes(e.status)){setData(null);failure.current(e);}}
  function refresh(){setKind('');setEntries({});setData(null);setVersion(v=>v+1);}
  useEffect(()=>{
    const n=++generation.current,ctrl=new AbortController(),options={signal:ctrl.signal};
    setData(null);setBusy(false);setError('');
    async function read(){
      await confirmDispatchScope(api,ctx,ctrl.signal);
      const [detail,state,field,billing]=await Promise.all([api.request(fieldPath,options),api.request(base,options),
        api.request(fieldPath+'/history',options),api.request(base+'/history',options)]);
      const source=await checkTicket(detail.ticket,job);
      if(source.id!==ticket.id||!Array.isArray(detail.allForms))throw Error('Refresh the selected ticket.');
      checkBillingHead(state,source);
      await Promise.all([checkTicketHistory(field,source),checkBillingHistory(billing,state)]);
      await confirmDispatchScope(api,ctx,ctrl.signal);
      if(current(n))setData({source,state,field,billing,forms:[...detail.allForms,...state.allForms]});
    }
    read().catch(e=>{if(current(n))handle(e);});
    return ()=>{++generation.current;ctrl.abort();};
  },[api,ctx,job,ticket.id,ticket.revision,fieldPath,base,version]);
  const pending=api.pendingServiceWrites(ctx,namespace).find(s=>s.ticketId===ticket.id);
  const form=(pending?data?.state.allForms:data?.state.forms)?.find(f=>f.kind===(pending?.kind??kind));
  const actionGroups=new Map();
  for(const action of (pending?[form].filter(Boolean):data?.state.forms??[])){
    const group=action.group??'Billing actions';
    if(!actionGroups.has(group))actionGroups.set(group,[]);
    actionGroups.get(group).push(action);
  }
  const events=data?[...data.billing.items,...data.field.items]:[];
  async function earlier(lane){
    if(active.current||!data[lane].nextBeforeRevision)return;
    const n=generation.current;active.current=true;setBusy(true);setError('');
    try{
      const previous=data[lane],url=(lane==='field'?fieldPath:base)+'/history?beforeRevision='+previous.nextBeforeRevision;
      const next=await api.request(url);
      if(lane==='field')await checkTicketHistory(next,data.source,previous.items.at(-1));
      else await checkBillingHistory(next,data.state,previous.items.at(-1));
      await confirmDispatchScope(api,ctx);
      if(current(n))setData({...data,[lane]:{...next,items:[...previous.items,...next.items]}});
    }catch(e){if(current(n))handle(e);}finally{active.current=false;if(current(n))setBusy(false);}
  }
  async function save(e){
    e.preventDefault();if(active.current||!form)return;
    const n=generation.current;active.current=true;setBusy(true);setError('');setMessage('');
    let command=pending;
    try{
      await confirmDispatchScope(api,ctx);
      if(!current(n))return;
      if(!command){
        const s=data.state;
        command=api.retainServiceWrite(ctx,namespace,ticket.id,form.kind,{expectedRevision:s.revision,expectedSha256:s.latestSha256,
          expectedTicketRevision:s.ticketRevision,expectedTicketSha256:s.ticketSha256,values:billingValues(form,entries)},ticket.number);
      }
      const result=await api.mutate(base+'/observations/'+encodeURIComponent(command.kind),
        {payload:command.payload,headers:{'idempotency-key':command.key}});
      const saved=result.event,p=command.payload;
      await checkBillingEvent(saved,{jobId:job.id,ticketId:ticket.id,ticketRevision:p.expectedTicketRevision,ticketSha256:p.expectedTicketSha256});
      if(saved.kind!==command.kind||saved.actor!==ctx.subject||saved.ticketRevision!==p.expectedTicketRevision||
        saved.revision!==p.expectedRevision+1||saved.previousSha256!==p.expectedSha256)throw Error('The billing receipt could not be confirmed.');
      await confirmDispatchScope(api,ctx);
      api.finishServiceWrite(command);
      if(current(n)){setMessage('Billing entry saved.');refresh();}
    }catch(e){
      if(command&&e.status&&e.status<500)api.finishServiceWrite(command);
      if(current(n)){
        if(e.status===409){refresh();setMessage('The entry was not saved. Review the refreshed field and billing histories before trying again.');}
        else handle(e);
      }
    }finally{active.current=false;if(current(n))setBusy(false);}
  }
  return <section>
    {message&&<p role="status">{message}</p>}
    {error&&<div role="alert">{error} <button className="text-button" onClick={refresh} disabled={busy}>Refresh billing</button></div>}
    {!data?(!error&&<p role="status">Loading billing history…</p>):<>
      <button type="button" className="button secondary" aria-expanded={showPosition} onClick={()=>setShowPosition(open=>!open)}>
        {showPosition?'Close reconciliation':'Billing reconciliation'}</button>
      {showPosition&&<ServiceBillingPosition {...{api,ctx,onFailure}} jobId={job.id} ticketId={ticket.id} branchId={job.branchId}/>}
      {job.state!=='archived'&&(data.state.forms.length>0||pending)&&<label>Billing action<select aria-label="Billing action" disabled={busy||Boolean(pending)} value={pending?.kind??kind}
        onChange={e=>{setKind(e.target.value);setEntries({});setError('');setMessage('');}}><option value="">Choose an action</option>
        {Array.from(actionGroups,([group,actions])=><optgroup key={group} label={group}>
          {actions.map(f=><option key={f.kind} value={f.kind}>{f.title}</option>)}</optgroup>)}</select></label>}
      {form&&<form className="protected-form" aria-label={form.title} onSubmit={save}>
        {pending?<p>Confirm the pending {form.title.toLowerCase()} entry using its original save request.</p>:
          <fieldset disabled={busy}>{form.fields.some(f=>f.key.endsWith('Cents'))&&<p>Enter amounts in US dollars.</p>}
            {form.fields.map(field=><BillingField key={field.key} {...{field,events}} forms={data.forms} value={entries[field.key]}
              change={value=>setEntries(old=>({...old,[field.key]:value}))}/>)}</fieldset>}
        <button className="button primary" disabled={busy}>{busy?'Working…':pending?'Confirm pending billing entry':'Save billing entry'}</button>
      </form>}
      {data.field.nextBeforeRevision&&<button className="button secondary" disabled={busy} onClick={()=>earlier('field')}>Load earlier field entries</button>}
      <h4>Billing history</h4>
      {data.billing.items.length===0?<p>No billing entries recorded.</p>:<ol>{data.billing.items.map(event=>{
        const f=data.state.allForms.find(def=>def.kind===event.kind);
        return <li key={event.id}><strong>{f?.title??readable(event.kind)} · Revision {event.revision}</strong>
          <p>{new Date(event.createdAt).toLocaleString()} · Field revision {event.ticketRevision}</p>
          <dl>{(f?.fields??[]).filter(field=>Object.hasOwn(event.values,field.key)).map(field=>{
            const value=event.values[field.key],ref=field.type==='event-reference'&&events.find(entry=>entry.id===value);
            return <React.Fragment key={field.key}><dt>{field.label}</dt><dd>{field.key.endsWith('Cents')?billingDollars(value):
              field.type==='event-reference'?(ref?referenceLabel(ref,data.forms):'Earlier source entry · '+value):
              field.type==='choice'?readable(value):String(value)}</dd></React.Fragment>;
          })}</dl>{event.amountCents!==undefined&&<p>Amount · {billingDollars(event.amountCents)}</p>}{event.summary&&<p>{event.summary}</p>}
        </li>;
      })}</ol>}
      {data.billing.nextBeforeRevision&&<button className="button secondary" disabled={busy} onClick={()=>earlier('billing')}>Load earlier billing entries</button>}
    </>}
  </section>;
}
export default function ServiceBilling(props){
  const [open,setOpen]=useState(false);
  return <details className="protected-form" onToggle={e=>setOpen(e.currentTarget.open)}><summary>Service billing</summary>
    {open&&<BillingDesk {...props}/>}</details>;
}
