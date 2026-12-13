import React,{useCallback,useEffect,useState} from 'react';
import ComparisonCatalog from './ComparisonCatalog.jsx';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {digest,human,uuid,workbookPin} from './GroupReportingFields.jsx';
import ComparativeFields,{comparativeInput} from './ComparativeFields.jsx';
import ComparisonHistory,{ComparisonReview} from './ComparisonHistory.jsx';
import {comparativeViews} from './comparative-statement-views.mjs';
import './group-reporting.css';

const path='/v1/comparative-statements';
function checked(raw,id){
  const w=raw?.workbook,h=raw?.history;
  if(w?.id!==id||!digest(w?.sha256)||!Number.isSafeInteger(w?.revision)||w.revision<1||!Array.isArray(h)||
    h.length!==w.revision||h.at(-1)?.sha256!==w.sha256||raw.latest?.sha256!==w.sha256)
    throw Error('The saved comparison edition could not be verified.');
  return raw;
}

function ComparisonForm({api,ctx,onFailure,scope,definition,detail:original,onSaved,onLock}){
  const [values,setValues]=useState({}),[latest,setLatest]=useState(null),[reviewed,setReviewed]=useState(null);
  const detail=reviewed??original;
  const op=useAmendmentAction({api,ctx,path,onFailure});
  useEffect(()=>{onLock(op.locked);return ()=>onLock(false);},[onLock,op.locked]);
  function change(key,value){
    setValues(old=>{
      if(definition.action==='classify_movement'&&key==='treatment'){
        const {bucket,operatingCents,investingCents,financingCents,...base}=old;
        return {...base,treatment:value,bucket:value==='documented_split'?'mixed':''};
      }
      return {...old,[key]:value};
    });
  }
  async function conflict(signal){
    if(!detail)return;
    const next=checked(await api.request(path+'/'+detail.workbook.id,{signal}),detail.workbook.id);
    if(!signal.aborted&&next.workbook.sha256!==detail.workbook.sha256)setLatest(next);
  }
  function submit(e){
    e.preventDefault();
    op.commit(()=>{
      const data={};
      for(const field of definition.fields){
        if(definition.action==='classify_movement'&&field.type==='signedCents'&&values.treatment!=='documented_split')continue;
        const v=values[field.key];
        if(v===null||v===undefined||typeof v==='string'&&v.trim()===''){
          if(field.optional)continue;
          throw Error('Complete '+field.label+'.');
        }
        data[field.key]=comparativeInput(field,v);
      }
      return {action:definition.action,data,...(definition.scope==='new'?{}:{workbook:workbookPin(detail.workbook)})};
    },r=>r?.event?.action===definition.action&&uuid(r.event.workbookId)&&digest(r.event.sha256),r=>onSaved(r.event),conflict);
  }
  return <form className="group-command" aria-label={definition.title+' entry'} onSubmit={submit}>
    <fieldset disabled={op.locked}><legend>{definition.title}</legend>
      {comparativeViews[definition.action]?.tip&&<p>{comparativeViews[definition.action].tip}</p>}
      <div className="group-fields">{definition.fields.map(field=><ComparativeFields key={field.key} {...{field,values,change,api,onFailure,detail,scope,action:definition.action}}/>)}</div>
    </fieldset>
    {definition.review&&detail&&<ComparisonReview detail={detail} values={values}/>}
    {op.error&&<p role="alert">{op.error}</p>}
    {latest&&<aside aria-label="Changed comparison"><p>Your entries are still here. Review the saved changes before retrying.</p>
      <ol>{latest.history.slice(detail.workbook.revision).map(e=><li key={e.sha256}>Edition {e.revision} · {comparativeViews[e.action]?.title??human(e.action)} · {e.data.reason}</li>)}</ol>
      <button type="button" className="button secondary" onClick={()=>{setReviewed(latest);setLatest(null);}}>Use reviewed comparison edition</button></aside>}
    <button className="button primary" disabled={op.busy||!!latest} type="submit">{op.busy?'Saving…':op.uncertain?'Retry this entry':definition.title}</button>
  </form>;
}

export default function ComparativeStatementsWorkspace({api,ctx,scope,onFailure}){
  const [id,select]=useState(''),[creating,setCreating]=useState(false),[detail,show]=useState(null),[forms,setForms]=useState([]);
  const [action,setAction]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[version,bump]=useState(0),[locked,onLock]=useState(false),[denied,deny]=useState(false);
  const failure=useCallback(e=>{if(e.status===403){deny(true);show(null);setForms([]);}else if(e.status===401)onFailure(e);},[onFailure]);
  useEffect(()=>{const ctrl=new AbortController();
    api.request(path+'/forms',{signal:ctrl.signal}).then(r=>{
      if(!Array.isArray(r.forms)||r.forms.some(f=>!f.action||!f.title||!Array.isArray(f.fields)))throw Error('The available comparison actions could not be read.');
      if(!ctrl.signal.aborted)setForms(r.forms);
    }).catch(e=>{if(!ctrl.signal.aborted){setError(e.message);failure(e);}});
    return ()=>ctrl.abort();
  },[api,version,failure]);
  useEffect(()=>{if(!id||denied)return;const ctrl=new AbortController();
    api.request(path+'/'+id,{signal:ctrl.signal}).then(r=>{
      const next=checked(r,id);if(!ctrl.signal.aborted)show(next);
    }).catch(e=>{if(!ctrl.signal.aborted){setError(e.message);failure(e);}});
    return ()=>ctrl.abort();
  },[api,id,version,denied,failure]);
  function open(next,newComparison=false){select(next);show(null);setCreating(newComparison);setAction('');setError('');setNotice('');}
  function saved(event){open(event.workbookId);setNotice('Saved comparison edition '+event.revision+'.');bump(n=>n+1);}
  const choices=forms.filter(f=>creating?f.scope==='new':detail&&f.scope!=='new');
  const definition=choices.find(f=>f.action===action)??choices[0];
  if(denied)return <p role="alert" className="protected-notice">Entity-wide finance access is required for comparative statements.</p>;
  return <section className="card padded group-reporting" aria-label="Comparative statements workspace">
    <div className="group-toolbar"><ComparisonCatalog key={version} {...{api,open,locked,selected:id,current:detail?.workbook,onFailure:failure}}/>
      <div className="group-buttons">{forms.some(f=>f.scope==='new')&&<button type="button" className="button primary" disabled={locked} onClick={()=>open('',true)}>New comparison</button>}
        <button type="button" className="text-button" disabled={locked} onClick={()=>{show(null);setError('');bump(n=>n+1);}}>Refresh comparisons</button></div></div>
    {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
    {id&&!detail&&!error&&<p role="status">Loading comparison…</p>}
    {detail&&<header><h2>{detail.workbook.title}</h2><p>{detail.workbook.periods?.prior??detail.workbook.periodStart} – {detail.workbook.periods?.current??detail.workbook.periodEnd} · USD · {human(detail.workbook.state)} · Edition {detail.workbook.revision}</p></header>}
    {!creating&&choices.length>0&&<label>Comparison action<select value={definition.action} disabled={locked} onChange={e=>setAction(e.target.value)}>
      {choices.map(f=><option key={f.action} value={f.action}>{f.title}</option>)}</select></label>}
    {definition&&<ComparisonForm key={[id,detail?.workbook.revision,definition.action].join(':')} {...{api,ctx,scope,detail,definition,onFailure:failure,onSaved:saved,onLock}}/>}
    {detail&&<ComparisonHistory key={detail.workbook.id} {...{detail,api,forms,onFailure:failure}}/>}
    {!id&&!creating&&!error&&<p>Choose a saved comparison or create one for two consecutive months.</p>}
  </section>;
}
