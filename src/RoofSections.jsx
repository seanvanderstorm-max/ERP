import SectionOperationsReview from './SectionOperationsReview.jsx';
import React,{useEffect,useRef,useState} from 'react';
import {TicketField} from './ServiceTickets.jsx';
import AllowanceBalance from './AllowanceBalance.jsx';
import SectionTicketPicker from './SectionTicketPicker.jsx';
import PropertyRoofHistory from './PropertyRoofHistory.jsx';
import {ticketValues} from './lib/service-tickets.mjs';
import {confirmDispatchScope} from './lib/service-dispatch.mjs';
import {verifySection,verifySectionEvent,verifySectionHistory} from './lib/roof-sections.mjs';

function EntryForm({api,ctx,job,base,section,form,history,forms,more,loadMore,pending,done,cancel,refresh,onFailure}){
  const [values,setValues]=useState(()=>pending?.payload.values??{}),[uncertain,setUncertain]=useState(Boolean(pending));
  const [error,setError]=useState(''),[conflict,setConflict]=useState(false),[busy,setBusy]=useState(false);
  const command=useRef(pending),saving=useRef(false),mounted=useRef(false);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  async function submit(e){
    e.preventDefault();if(saving.current)return;saving.current=true;setBusy(true);setError('');
    try{
      await confirmDispatchScope(api,ctx);
      if(!mounted.current)return;
      if(!command.current){
        const fields=ticketValues(form,values);
        const payload=section?{expectedRevision:section.revision,expectedSha256:section.latestSha256,values:fields}:{jobRevision:job.revision,values:fields};
        command.current=api.retainServiceWrite(ctx,'roof-sections/'+job.id,section?.id??null,form.kind,payload);
      }
      const cmd=command.current;
      const result=await api.mutate(section?base+'/'+section.id+'/observations/'+encodeURIComponent(form.kind):base,
        {payload:cmd.payload,headers:{'idempotency-key':cmd.key}});
      await verifySection(result.section,job);await verifySectionEvent(result.event,result.section.id);
      if(result.event.jobId!==job.id||result.event.kind!==form.kind||result.event.actor!==ctx.subject||
        result.event.revision!==(cmd.payload.expectedRevision??0)+1||result.event.previousSha256!==(cmd.payload.expectedSha256??null)||
        section&&section.id!==result.section.id)throw Error('Refresh the section to confirm the saved entry.');
      if(mounted.current){api.finishServiceWrite(cmd);command.current=null;done(result.section.id);}
    }catch(e){
      if(mounted.current){
        setError(e.message);setConflict(e.status===409);
        const retry=Boolean(command.current)&&(!e.status||e.status>=500);setUncertain(retry);
        if(!retry){api.finishServiceWrite(command.current);command.current=null;}
        if(e.status===401||e.status===403)onFailure(e);
      }
    }finally{saving.current=false;if(mounted.current)setBusy(false);}
  }
  return <form className="protected-form" aria-label={form.title} onSubmit={submit}>
    <fieldset disabled={busy||uncertain||conflict}>{form.fields.map(field=>{
      const input={field,value:values[field.key],onChange:v=>setValues(old=>({...old,[field.key]:v}))};
      return field.type==='ticket-reference'?<SectionTicketPicker key={field.key} {...input} {...{api,ctx,job,onFailure}} path={base+'/'+section.id}/>:
        <TicketField key={field.key} {...input} {...{forms,history}}/>;
    })}</fieldset>
    {['allowance_use','allowance_restore'].includes(form.kind)&&(values.allowance||values.use)&&<AllowanceBalance
      key={values.allowance||values.use} {...{api,base,job,section,onFailure}} sourceId={values.allowance||values.use}
      sourceSha256={history.find(e=>e.id===(values.allowance||values.use))?.sha256}/>}
    {more&&form.fields.some(f=>f.type==='event-reference')&&<button type="button" className="text-button" onClick={loadMore}>Load earlier reference choices</button>}
    {error&&<p role="alert">{error}</p>}
    <div className="protected-actions">
      <button className="button primary" disabled={busy||conflict}>{busy?'Saving…':uncertain?'Retry section save':section?'Save section entry':'Save roof section'}</button>
      {conflict&&<button type="button" className="button secondary" onClick={refresh}>Refresh roof section</button>}
      <button type="button" className="text-button" disabled={busy||uncertain} onClick={cancel}>Cancel</button>
    </div>
  </form>;
}

function SectionHistory({items,forms}){
  const labels=new Map(forms.map(form=>[form.kind,form]));
  return <section><h4>Section history</h4><ol>{items.map(event=>{
    const form=labels.get(event.kind);
    return <li key={event.id}><strong>{form?.title??event.kind} · Revision {event.revision}</strong>
      <p>{new Date(event.createdAt).toLocaleString()}</p>
      <dl>{form?.fields.filter(f=>Object.hasOwn(event.values,f.key)).map(f=>{
        const v=event.values[f.key],source=f.type==='event-reference'&&items.find(e=>e.id===v);
        return <React.Fragment key={f.key}><dt>{f.label}</dt><dd>{f.type==='ticket-reference'&&event.summary?event.summary:f.type==='event-reference'?(source?(labels.get(source.kind)?.title??source.kind)+' · Revision '+source.revision:'Earlier section entry'):String(v)}</dd></React.Fragment>;
      })}</dl>{event.summary&&event.kind!=='service_link'&&<p>{event.summary}</p>}</li>;
  })}</ol></section>;
}

export function SectionRegister({job,ctx,api,onFailure,initialSectionId=''}){
  const base='/v1/jobs/'+encodeURIComponent(job.id)+'/roof-sections';
  const [id,setId]=useState(initialSectionId),[cursors,setCursors]=useState([null]),[version,setVersion]=useState(0);
  const [timeline,setTimeline]=useState(false);
  const [data,setData]=useState(null),[kind,setKind]=useState(''),[error,setError]=useState(''),[loadingMore,setLoadingMore]=useState(false);
  const request=useRef(0),morePending=useRef(false),failure=useRef(onFailure);failure.current=onFailure;
  const cursor=cursors.at(-1),canWrite=job.state!=='archived'&&ctx.grants.includes('jobs:update');
  const pending=api.pendingServiceWrites(ctx,'roof-sections/'+job.id).find(c=>c.ticketId===(id||null));
  function report(e){setError(e.message);if(e.status===401||e.status===403)failure.current(e);}
  useEffect(()=>{
    const n=++request.current,ctrl=new AbortController();
    setData(null);setError('');setLoadingMore(false);morePending.current=false;
    async function read(){
      await confirmDispatchScope(api,ctx,ctrl.signal);let next;
      if(id){
        const [detail,history]=await Promise.all([api.request(base+'/'+id,{signal:ctrl.signal}),api.request(base+'/'+id+'/history',{signal:ctrl.signal})]);
        await verifySection(detail.section,job);if(detail.section.id!==id)throw Error('The selected roof section changed.');
        await verifySectionHistory(history,detail.section);next={detail,history};
      }else{
        const list=await api.request(base+(cursor?'?beforeNumber='+cursor:''),{signal:ctrl.signal});
        if(!Array.isArray(list.items)||!Array.isArray(list.forms)||list.items.some((s,i)=>s.number>=(i?list.items[i-1].number:cursor??Infinity))||
          list.nextBeforeNumber!==null&&list.nextBeforeNumber!==list.items.at(-1)?.number)throw Error('Refresh the roof section list.');
        await Promise.all(list.items.map(section=>verifySection(section,job)));next={list};
      }
      await confirmDispatchScope(api,ctx,ctrl.signal);if(!ctrl.signal.aborted&&request.current===n)setData(next);
    }
    read().catch(e=>{if(!ctrl.signal.aborted)report(e);});
    return()=>{ctrl.abort();request.current++;};
  },[base,ctx,job,id,cursor,version,api]);
  async function loadMore(){
    if(morePending.current||!data?.history?.nextBeforeRevision)return;
    const n=request.current;morePending.current=true;setLoadingMore(true);
    try{
      await confirmDispatchScope(api,ctx);
      const history=await api.request(base+'/'+id+'/history?beforeRevision='+data.history.nextBeforeRevision);
      await verifySectionHistory(history,data.detail.section,data.history.items.at(-1));await confirmDispatchScope(api,ctx);
      if(n===request.current)setData({...data,history:{...history,items:[...data.history.items,...history.items]}});
    }catch(e){if(n===request.current)report(e);}
    finally{if(n===request.current){morePending.current=false;setLoadingMore(false);}}
  }
  function select(next){setKind('');setData(null);setId(next);setVersion(v=>v+1);}
  const section=data?.detail?.section,forms=data?.detail?.allForms??data?.list?.forms??[],choices=data?.detail?.forms??[];
  const form=forms.find(f=>f.kind===kind);
  if(timeline&&data?.list)return <PropertyRoofHistory {...{api,ctx,job,base,forms,onFailure}} onBack={()=>setTimeline(false)}/>;
  return <section aria-label="Property roof sections">
    {id&&!initialSectionId&&<button type="button" className="text-button" onClick={()=>select('')}>Back to roof sections</button>}
    {error&&<p role="alert">{error} <button type="button" onClick={()=>select(id)}>Refresh sections</button></p>}
    {!data&&!error&&<p role="status">Loading roof sections…</p>}
    {data?.list&&<><p>Sections belong to this property and branch. Jobs at the same site share their history.</p>
      <button type="button" className="button secondary" onClick={()=>setTimeline(true)}>Property roof history</button>
      {canWrite&&!kind&&!pending&&<button type="button" className="button primary" onClick={()=>setKind('register')}>New roof section</button>}
      {!data.list.items.length?<p>No roof sections recorded.</p>:<div className="protected-records">{data.list.items.map(s=><article key={s.id}>
        <div><strong>{s.name}</strong><p>Section {s.number} · {s.location} · {s.roofSystem}</p></div>
        <button type="button" className="button secondary" onClick={()=>select(s.id)}>Open roof section</button></article>)}</div>}
      <nav className="protected-actions" aria-label="Roof section pages">
        <button disabled={cursors.length===1} onClick={()=>{setKind('');setCursors(cursors.slice(0,-1));}}>Previous sections</button>
        <button disabled={!data.list.nextBeforeNumber} onClick={()=>{setKind('');setCursors([...cursors,data.list.nextBeforeNumber]);}}>Next sections</button>
      </nav></>}
    {section&&<><h3>{section.name}</h3><p>Section {section.number} · {section.location} · {section.roofSystem}</p><SectionOperationsReview key={section.id+section.revision} {...{api,base,section,onFailure}}/>
      {canWrite&&choices.length>0&&!pending&&<label>Section action<select aria-label="Section action" value={kind} onChange={e=>setKind(e.target.value)}>
        <option value="">Choose an action</option>{choices.map(f=><option key={f.kind} value={f.kind}>{f.title}</option>)}</select></label>}</>}
    {canWrite&&pending&&kind!==pending.kind&&<button type="button" className="button secondary" onClick={()=>setKind(pending.kind)}>Recover pending section save</button>}
    {canWrite&&form&&<EntryForm key={(id||'new')+kind} {...{api,ctx,job,base,section,form,forms,pending,onFailure,loadMore}}
      history={data.history?.items??[]} more={Boolean(data.history?.nextBeforeRevision)} done={select} cancel={()=>setKind('')} refresh={()=>select(id)}/>}
    {section&&<><SectionHistory items={data.history.items} forms={forms}/>
      {data.history.nextBeforeRevision&&<button type="button" disabled={loadingMore} onClick={loadMore}>Load earlier section entries</button>}</>}
  </section>;
}

export default function RoofSections(props){
  const [open,setOpen]=useState(false);
  return <details onToggle={e=>setOpen(e.currentTarget.open)}><summary>Roof sections</summary>{open&&<SectionRegister {...props}/>}</details>;
}
