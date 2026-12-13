import React,{useCallback,useEffect,useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {digest,human,uuid,workbookPin} from './GroupReportingFields.jsx';
import ReportWorkbookPicker from './ReportWorkbookPicker.jsx';
import ManagementFields,{managementInput} from './ManagementFields.jsx';
import ManagementHistory from './ManagementHistory.jsx';
import ManagementReviewEvidence from './ManagementReviewEvidence.jsx';
import {managementViews} from './management-statement-views.mjs';
import './group-reporting.css';

const path='/v1/management-statements';
function verified(raw,id){
  const book=raw?.workbook,history=raw?.history;
  if(book?.id!==id||!digest(book.sha256)||!Number.isSafeInteger(book.revision)||book.revision<1||
    !Array.isArray(history)||history.length!==book.revision||history.at(-1)?.sha256!==book.sha256||raw.latest?.sha256!==book.sha256)
    throw Error('The management statement could not be verified. Refresh and try again.');
  return raw;
}
function Entry({api,ctx,scope,definition,original,onFailure,onSaved,onLock}){
  const [values,setValues]=useState({}),[latest,setLatest]=useState(null),[reviewed,setReviewed]=useState(null);
  const detail=reviewed??original,op=useAmendmentAction({api,ctx,path,onFailure});
  useEffect(()=>{onLock(op.locked);return ()=>onLock(false);},[op.locked,onLock]);
  function change(key,value){
    setValues(old=>{
      if(key==='account'&&old.account!==value){
        const {allocation,allocations,grossRows,zeroActivity,...rest}=old;
        return {...rest,account:value};
      }
      return {...old,[key]:value};
    });
  }
  async function conflict(signal){
    if(!detail)return;
    const id=detail.workbook.id,fresh=verified(await api.request(path+'/'+id,{signal}),id);
    if(!signal.aborted&&fresh.workbook.sha256!==detail.workbook.sha256)setLatest(fresh);
  }
  function submit(e){
    e.preventDefault();
    op.commit(()=>{
      const data={};
      for(const field of definition.fields){
        if(field.type==='managementAllocations'&&values.zeroActivity==='confirmed_no_gross_activity'){data[field.key]=[];continue;}
        const value=values[field.key];
        if(value==null||typeof value==='string'&&!value.trim()){
          if(field.optional)continue;
          throw Error('Complete '+field.label+'.');
        }
        data[field.key]=managementInput(field,value);
      }
      return {action:definition.action,data,...(definition.scope==='new'?{}:{workbook:workbookPin(detail.workbook)})};
    },r=>r?.event?.action===definition.action&&uuid(r.event.workbookId)&&digest(r.event.sha256),r=>onSaved(r.event),conflict);
  }
  return <form className="group-command" aria-label={definition.title+' entry'} onSubmit={submit}><fieldset disabled={op.locked}><legend>{definition.title}</legend>
    <p>{managementViews[definition.action]?.tip}</p><div className="group-fields">{definition.fields.map(field=>
      <ManagementFields key={field.key} {...{field,values,change,detail,scope,api,onFailure,action:definition.action}}/>)}</div></fieldset>
    {detail&&definition.review&&<ManagementReviewEvidence {...{detail,values}}/>}
    {op.error&&<p role="alert">{op.error}</p>}
    {latest&&<aside aria-label="Changed statement"><p>Your entries are still here. Review the new editions before retrying.</p>
      <ol>{latest.history.slice(detail.workbook.revision).map(e=><li key={e.sha256}>Edition {e.revision} · {managementViews[e.action]?.title??human(e.action)} · {e.data.reason}</li>)}</ol>
      <button type="button" className="button secondary" onClick={()=>{setReviewed(latest);setLatest(null);}}>Use reviewed statement edition</button></aside>}
    <button className="button primary" type="submit" disabled={op.busy||!!latest}>{op.busy?'Saving…':op.uncertain?'Retry this entry':definition.title}</button></form>;
}

export default function ManagementStatementsWorkspace({api,ctx,scope,onFailure}){
  const [id,select]=useState(''),[creating,create]=useState(false),[detail,show]=useState(null),[forms,setForms]=useState([]);
  const [action,choose]=useState(''),[error,fail]=useState(''),[notice,notify]=useState(''),[version,refresh]=useState(0),[locked,lock]=useState(false),[denied,deny]=useState(false);
  const failure=useCallback(e=>{if(e.status===403){deny(true);show(null);setForms([]);}else if(e.status===401)onFailure(e);},[onFailure]);
  useEffect(()=>{
    const ctrl=new AbortController();
    api.request(path+'/forms',{signal:ctrl.signal}).then(r=>{
      if(!Array.isArray(r.forms)||r.forms.some(f=>!f.action||!f.title||!Array.isArray(f.fields)))throw Error('The statement actions could not be read.');
      if(!ctrl.signal.aborted)setForms(r.forms);
    }).catch(e=>{if(!ctrl.signal.aborted){fail(e.message);failure(e);}});
    return ()=>ctrl.abort();
  },[api,version,failure]);
  useEffect(()=>{
    if(!id||denied)return;
    const ctrl=new AbortController();
    api.request(path+'/'+id,{signal:ctrl.signal}).then(r=>{const data=verified(r,id);if(!ctrl.signal.aborted)show(data);})
      .catch(e=>{if(!ctrl.signal.aborted){fail(e.message);failure(e);}});
    return ()=>ctrl.abort();
  },[api,id,version,denied,failure]);
  function open(next,isNew=false){select(next);show(null);create(isNew);choose('');fail('');notify('');}
  function saved(event){open(event.workbookId);notify('Saved statement edition '+event.revision+'.');refresh(n=>n+1);}
  const choices=forms.filter(f=>creating?f.scope==='new':detail&&f.scope!=='new');
  const definition=choices.find(f=>f.action===action)??choices[0];
  if(denied)return <p role="alert">Entity-wide finance access is required for management statements.</p>;
  return <section className="card padded group-reporting" aria-label="Management statements workspace">
    <div className="group-toolbar"><ReportWorkbookPicker key={version} {...{api,path}} current={id?{id,title:detail?.workbook.title}:null}
      label="Management workbooks" noun="statement" disabled={locked} onFailure={failure} onChange={next=>open(next)}/>
      <div className="group-buttons">{forms.some(f=>f.scope==='new')&&<button type="button" disabled={locked} className="button primary" onClick={()=>open('',true)}>New management statement</button>}
        <button type="button" className="text-button" disabled={locked} onClick={()=>{show(null);fail('');refresh(n=>n+1);}}>Refresh statements</button></div></div>
    {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}{id&&!detail&&!error&&<p role="status">Loading statement…</p>}
    {detail&&<header><h2>{detail.workbook.title}</h2><p>{detail.workbook.month} · USD accrual · {human(detail.workbook.state)} · Edition {detail.workbook.revision}</p></header>}
    {!creating&&choices.length>0&&<label>Statement action<select disabled={locked} value={definition.action} onChange={e=>choose(e.target.value)}>
      {choices.map(f=><option value={f.action} key={f.action}>{f.title}</option>)}</select></label>}
    {definition&&<Entry key={[id,detail?.workbook.revision,definition.action].join(':')} original={detail} {...{api,ctx,scope,definition,onFailure:failure,onSaved:saved,onLock:lock}}/>}
    {detail&&<ManagementHistory key={id} {...{api,detail,forms,onFailure:failure}}/>}
    {!id&&!creating&&!error&&<p>Choose a saved statement or start a reporting month.</p>}</section>;
}
