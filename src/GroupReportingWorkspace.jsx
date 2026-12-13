import React,{useCallback,useEffect,useState} from 'react';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {CashSearchControls,useCashSearch} from './CashPagedSearch.jsx';
import {GroupField,GroupValue,digest,groupPath,human,uuid,workbookPin} from './GroupReportingFields.jsx';
import GroupAddress from './GroupAddress.jsx';
import GroupRoster from './GroupRoster.jsx';
import {GroupReports} from './GroupReports.jsx';
import {ShareDestination} from './GroupShare.jsx';
import {dollarsToCents} from './lib/inventory-money.mjs';
import './group-reporting.css';

function BookPicker({api,onFailure,id,current,open,disabled}){
  const page=useInventoryPage(api,groupPath,r=>r.items,onFailure);
  const [query,setQuery]=useState('');
  const search=useCashSearch(api,groupPath,onFailure);
  const rows=search.query?search.items:page.items;
  return <div className="group-picker"><label>Find workbooks<input type="search" value={query} disabled={disabled}
    onChange={e=>{setQuery(e.target.value);search.clear();}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();search.run(query);}}}/></label>
    <CashSearchControls {...{search,disabled}} draft={query} buttonLabel="Search all workbooks"/>
    <label>Workbooks<select aria-label="Workbooks" value={id} disabled={disabled} onChange={e=>open(e.target.value)}>
      <option value="">Choose a workbook</option>{id&&!rows.some(w=>w.id===id)&&<option value={id}>{current?.title??'Selected workbook'}</option>}
      {rows.map(w=><option key={w.id} value={w.id}>{w.title} · {human(w.kind)}</option>)}</select></label>
    {!search.query&&<PageControls page={page} label="Load more workbooks"/>}</div>;
}
function GroupForm({api,ctx,definition,detail:initialDetail,jobs,onFailure,onLock,onSaved}){
  const [values,setValues]=useState({});
  const [reviewed,setReviewed]=useState(null),[newer,setNewer]=useState(null);
  const detail=reviewed??initialDetail;
  async function onConflict(signal){
    if(!detail?.workbook)return;
    const head=detail.workbook;
    const current=await api.request(groupPath+'/'+head.id,{signal});
    if(signal.aborted)return;
    if(current?.workbook?.id!==head.id||!digest(current.workbook.sha256)||!Array.isArray(current.history)||current.history.at(-1)?.sha256!==current.workbook.sha256)
      throw Error('Could not verify the latest workbook. Your entries are still here.');
    if(current.workbook.sha256!==head.sha256)setNewer(current);
  }
  const op=useAmendmentAction({api,ctx,path:groupPath,onFailure});
  useEffect(()=>{onLock(op.locked);return ()=>onLock(false);},[op.locked,onLock]);
  const change=(key,value)=>setValues(old=>key==='evidenceKind'?{...old,[key]:value,rows:null,evidence:null}:{...old,[key]:value});
  function submit(e){
    e.preventDefault();
    op.commit(()=>{
      const data={};
      for(const f of definition.fields){
        if(definition.action==='assess_group_ownership'&&values.treatment!=='reviewed_book_value_elimination'&&['adjustment','investmentCode','equityCode'].includes(f.key))continue;
        if(values.evidenceKind==='new_company_zero'&&f.type==='document')continue;
        if(values.evidenceKind==='new_company_zero'&&f.type==='rows'){data[f.key]=[];continue;}
        const raw=values[f.key],v=typeof raw==='string'?raw.trim():raw;
        if(v===null||v===undefined||v===''){if(f.optional)continue;throw Error('Complete '+f.label+'.');}
        data[f.key]=f.type==='cents'?dollarsToCents(v):v;
      }
      const target=['new','inbox'].includes(definition.scope)?null:detail?.workbook;
      return {action:definition.action,data,...(target?{workbook:workbookPin(target)}:{})};
    },r=>r?.event?.action===definition.action&&uuid(r.event.workbookId)&&digest(r.event.sha256),async r=>onSaved(r.event),onConflict);
  }
  return <form className="group-command" aria-label={definition.title+' entry'} onSubmit={submit}>
    <fieldset disabled={op.locked}><legend>{definition.title}</legend>
      <div className="group-fields">{definition.fields.map(field=><GroupField key={field.key}
        {...{field,values,change,api,ctx,detail,jobs,onFailure,definition}}/>)}</div></fieldset>
    {definition.action==='share_entity_balance'&&<ShareDestination detail={detail}/>}
    {op.error&&<p role="alert">{op.error}</p>}
    {newer&&<aside aria-label="Updated reporting edition"><p>Another entry changed this workbook. Your form entries are still here.</p>
      <details><summary>Review changes through edition {newer.workbook.revision}</summary>
        <ol>{newer.history.filter(h=>h.revision>detail.workbook.revision).map(h=><li key={h.sha256}>Edition {h.revision} · {human(h.action)} · {h.data.reason}</li>)}</ol></details>
      <button type="button" className="button secondary" onClick={()=>{setReviewed(newer);setNewer(null);}}>Use reviewed workbook edition</button></aside>}
    <button className="button primary" type="submit" disabled={op.busy||!!newer}>{op.busy?'Saving…':op.uncertain?'Retry this entry':definition.title}</button></form>;
}
function HistoryEdition({event:e}){
  const [opened,setOpened]=useState(false);
  return <details onToggle={ev=>{if(ev.target===ev.currentTarget)setOpened(ev.currentTarget.open);}}>
    <summary>Edition {e.revision} · {human(e.action)}</summary>
    {opened&&<><p>{e.data.reason}</p><GroupValue name="result" value={e.result}/>
      <dl className="group-facts"><dt>Fingerprint</dt><dd>{e.sha256}</dd></dl></>}</details>;
}
function WorkbookHeader({workbook}){
  return <header><h2>{workbook.title}</h2><p>{workbook.kind==='source'?'Source entity workbook':'Group workbook'} · {workbook.currency} · Edition {workbook.revision}</p>
    <p>Reporting period · {workbook.periodStart} to {workbook.periodEnd}</p></header>;
}
function GroupDetails({detail,api,forms,onFailure}){
  const {history}=detail;
  const [expanded,expand]=useState(10);
  return <section aria-label="Reporting workbook">
    <h2 className="group-section-title">Workbook reports</h2>
    <GroupRoster detail={detail}/>
    <GroupReports {...{detail,api,forms,onFailure}}/>
    <details><summary>Workbook history ({history.length})</summary>
      <ol className="group-history">{history.slice(-expanded).reverse().map(e=><li key={e.sha256}><HistoryEdition event={e}/></li>)}</ol>
      {expanded<history.length&&<button type="button" className="text-button" onClick={()=>expand(n=>n+25)}>Earlier editions</button>}</details></section>;
}
export default function GroupReportingWorkspace({api,ctx,jobs,onFailure}){
  const [id,select]=useState(''),[view,setView]=useState(''),[action,setAction]=useState(''),[detail,setDetail]=useState(null);
  const [version,bump]=useState(0),[forms,setForms]=useState([]),[error,setError]=useState(''),[notice,setNotice]=useState(''),[denied,setDenied]=useState(false),[locked,setLocked]=useState(false);
  const failure=useCallback(e=>{if(e.status===403){setDenied(true);setForms([]);setDetail(null);setNotice('');}else if(e.status===401)onFailure(e);},[onFailure]);
  useEffect(()=>{const ctl=new AbortController();
    api.request(groupPath+'/forms',{signal:ctl.signal}).then(r=>{
      if(!Array.isArray(r.forms)||r.forms.some(f=>!f.title||!f.action||!Array.isArray(f.fields)))throw Error('Could not read reporting actions.');
      if(!ctl.signal.aborted)setForms(r.forms);
    }).catch(e=>{if(!ctl.signal.aborted){setError(e.message);failure(e);}});return ()=>ctl.abort();
  },[api,failure,version]);
  useEffect(()=>{if(!id||denied)return;const ctl=new AbortController();
    api.request(groupPath+'/'+id,{signal:ctl.signal}).then(r=>{
      const w=r?.workbook;
      if(w?.id!==id||!digest(w.sha256)||!Number.isSafeInteger(w.revision)||!Array.isArray(r.history)||r.history.length!==w.revision||
         r.history.at(-1)?.sha256!==w.sha256)throw Error('Could not verify this workbook edition.');
      if(!ctl.signal.aborted)setDetail(r);
    }).catch(e=>{if(!ctl.signal.aborted){setDetail(null);setError(e.message);failure(e);}});return ()=>ctl.abort();
  },[api,id,failure,version,denied]);
  function open(next,mode=''){select(next);setView(mode);setDetail(null);setAction('');setError('');setNotice('');}
  function refresh(){setDetail(null);setError('');bump(n=>n+1);}
  function saved(event){open(event.workbookId);setNotice('Saved reporting edition '+event.revision+'.');bump(n=>n+1);}
  const available=forms.filter(f=>view==='new'?f.scope==='new':view==='inbox'?f.scope==='inbox':
    detail&&[detail.workbook.kind,'either'].includes(f.scope));
  const definition=available.find(f=>f.action===action)??available[0];
  if(denied)return <p className="protected-notice" role="alert">Entity-wide financial access is required to open group reporting.</p>;
  return <div className="card padded group-reporting" aria-label="Group reporting workspace">
    <div className="group-toolbar"><BookPicker key={version} {...{id,current:detail?.workbook,api,open,onFailure:failure,disabled:locked}}/>
      <div className="group-buttons">{forms.some(f=>f.scope==='new')&&<button type="button" className="button secondary" disabled={locked} onClick={()=>open('','new')}>New group</button>}
      {forms.some(f=>f.scope==='inbox')&&<button type="button" className="button secondary" disabled={locked} onClick={()=>open('','inbox')}>Open inbox</button>}
      <button type="button" className="text-button" disabled={locked} onClick={refresh}>Refresh reporting</button></div></div>
    <GroupAddress entity={ctx.entityId}/>
    {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
    {id&&!detail&&!error&&<p role="status">Loading reporting workbook…</p>}
    {detail&&<WorkbookHeader workbook={detail.workbook}/>}
    {available.length>0&&view!=='new'&&<label>{view==='inbox'?'Inbox action':'Group action'}<select value={definition.action} disabled={locked}
      onChange={e=>setAction(e.target.value)}>{available.map(f=><option value={f.action} key={f.action}>{f.title}</option>)}</select></label>}
    {definition&&<GroupForm key={[id,detail?.workbook.revision,definition.action].join(':')} {...{api,ctx,definition,detail,jobs,onFailure:failure,onLock:setLocked,onSaved:saved,onConflict:refresh}}/>}
    {detail&&<GroupDetails key={detail.workbook.id} {...{detail,api,forms,onFailure:failure}}/>}
    {!id&&!view&&!error&&<p>Choose a workbook to review a reporting period.</p>}
  </div>;
}
