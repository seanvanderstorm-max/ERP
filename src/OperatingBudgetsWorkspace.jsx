import BudgetReviewBasis from './BudgetReviewBasis.jsx';
import React,{useCallback,useEffect,useState} from 'react';
import BudgetCatalog from './BudgetCatalog.jsx';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {digest,human,uuid,workbookPin} from './GroupReportingFields.jsx';
import BudgetFields,{budgetInput} from './BudgetFields.jsx';
import BudgetHistory from './BudgetHistory.jsx';
import {budgetViews} from './operating-budget-views.mjs';
import './group-reporting.css';

const path='/v1/operating-budgets';
function checked(raw,id){
  const w=raw?.workbook,h=raw?.history;
  if(w?.id!==id||!digest(w?.sha256)||!Number.isSafeInteger(w?.revision)||w.revision<1||!Array.isArray(h)||
    h.length!==w.revision||h.at(-1)?.sha256!==w.sha256||raw.latest?.sha256!==w.sha256)
    throw Error('The saved budget edition could not be verified.');
  return raw;
}

function BudgetForm({api,ctx,onFailure,scope,definition,detail:original,onSaved,onLock}){
  const [values,setValues]=useState({}),[latest,setLatest]=useState(null),[reviewed,setReviewed]=useState(null);
  const detail=reviewed??original;
  const op=useAmendmentAction({api,ctx,path,onFailure});
  useEffect(()=>{onLock(op.locked);return ()=>onLock(false);},[onLock,op.locked]);
  function change(key,value){setValues(old=>({...old,[key]:value}));}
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
        const v=values[field.key];
        if(v===null||v===undefined||typeof v==='string'&&v.trim()===''){
          if(field.optional)continue;
          throw Error('Complete '+field.label+'.');
        }
        data[field.key]=budgetInput(field,v);
      }
      return {action:definition.action,data,...(definition.scope==='new'?{}:{workbook:workbookPin(detail.workbook)})};
    },r=>r?.event?.action===definition.action&&uuid(r.event.workbookId)&&digest(r.event.sha256),r=>onSaved(r.event),conflict);
  }
  return <form className="group-command" aria-label={definition.title+' entry'} onSubmit={submit}>
    <fieldset disabled={op.locked}><legend>{definition.title}</legend>
      {budgetViews[definition.action]?.tip&&<p>{budgetViews[definition.action].tip}</p>}
      <div className="group-fields">{definition.fields.map(field=><BudgetFields key={field.key} {...{field,values,change,api,onFailure,detail,scope,action:definition.action}}/>)}</div>
    </fieldset>
    {detail&&<BudgetReviewBasis {...{detail,values,action:definition.action}}/>}
    {op.error&&<p role="alert">{op.error}</p>}
    {latest&&<aside aria-label="Changed budget"><p>Your entries are still here. Review the saved changes before retrying.</p>
      <ol>{latest.history.slice(detail.workbook.revision).map(e=><li key={e.sha256}>Edition {e.revision} · {budgetViews[e.action]?.title??human(e.action)} · {e.data.reason}</li>)}</ol>
      <button type="button" className="button secondary" onClick={()=>{setReviewed(latest);setLatest(null);}}>Use reviewed budget edition</button></aside>}
    <button className="button primary" disabled={op.busy||!!latest} type="submit">{op.busy?'Saving…':op.uncertain?'Retry this entry':definition.title}</button>
  </form>;
}

export default function OperatingBudgetsWorkspace({api,ctx,scope,onFailure}){
  const [id,select]=useState(''),[creating,setCreating]=useState(false),[detail,show]=useState(null),[forms,setForms]=useState([]);
  const [action,setAction]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState(''),[version,bump]=useState(0),[locked,onLock]=useState(false),[denied,deny]=useState(false);
  const failure=useCallback(e=>{if(e.status===403){deny(true);show(null);setForms([]);}else if(e.status===401)onFailure(e);},[onFailure]);
  useEffect(()=>{const ctrl=new AbortController();
    api.request(path+'/forms',{signal:ctrl.signal}).then(r=>{
      if(!Array.isArray(r.forms)||r.forms.some(f=>!f.action||!f.title||!Array.isArray(f.fields)))throw Error('The available budget actions could not be read.');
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
  function open(next,newBudget=false){select(next);show(null);setCreating(newBudget);setAction('');setError('');setNotice('');}
  function saved(event){open(event.workbookId);setNotice('Saved budget edition '+event.revision+'.');bump(n=>n+1);}
  const choices=forms.filter(f=>creating?f.scope==='new':detail&&f.scope==='budget');
  const definition=choices.find(f=>f.action===action)??choices[0];
  if(denied)return <p role="alert" className="protected-notice">Entity-wide finance access is required for operating budgets.</p>;
  return <section className="card padded group-reporting" aria-label="Operating budgets workspace">
    <div className="group-toolbar"><BudgetCatalog key={version} {...{api,open,locked,selected:id,current:detail?.workbook,onFailure:failure}}/>
      <div className="group-buttons">{forms.some(f=>f.scope==='new')&&<button type="button" className="button primary" disabled={locked} onClick={()=>open('',true)}>New budget</button>}
        <button type="button" className="text-button" disabled={locked} onClick={()=>{show(null);setError('');bump(n=>n+1);}}>Refresh budgets</button></div></div>
    {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
    {id&&!detail&&!error&&<p role="status">Loading budget…</p>}
    {detail&&<header><h2>{detail.workbook.title}</h2><p>{detail.workbook.periodStart??detail.workbook.startMonth} – {detail.workbook.periodEnd??detail.workbook.endMonth} · USD · {human(detail.workbook.state)} · Edition {detail.workbook.revision}</p></header>}
    {!creating&&choices.length>0&&<label>Budget action<select value={definition.action} disabled={locked} onChange={e=>setAction(e.target.value)}>
      {choices.map(f=><option key={f.action} value={f.action}>{f.title}</option>)}</select></label>}
    {definition&&<BudgetForm key={[id,detail?.workbook.revision,definition.action].join(':')} {...{api,ctx,scope,detail,definition,onFailure:failure,onSaved:saved,onLock}}/>}
    {detail&&<BudgetHistory key={detail.workbook.id} {...{detail,api,forms,onFailure:failure}}/>}
    {!id&&!creating&&!error&&<p>Select a saved budget or create one for your first fiscal year.</p>}
  </section>;
}
