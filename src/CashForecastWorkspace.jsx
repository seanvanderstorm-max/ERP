import React,{useCallback,useEffect,useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
import {showCents} from './lib/inventory-money.mjs';
import {cashPath,ForecastField,inputValue,words} from './CashForecastFields.jsx';
import CashPlanDetails from './CashPlanDetails.jsx';
import CashPlanOrigin from './CashPlanOrigin.jsx';
import CashEntryPreview from './CashEntryPreview.jsx';
import {CashSearchControls,useCashSearch} from './CashPagedSearch.jsx';
import './cash-forecast.css';

const isId=value=>typeof value==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value);
const isHash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const isCents=value=>typeof value==='string'&&/^-?\d+$/.test(value);
const isDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value);
function verifiedPlan(raw,id){
  const p=raw?.plan;
  if(!p||!isId(p.id)||p.id!==id||!Number.isSafeInteger(p.revision)||p.revision<1||!isHash(p.sha256)||
    typeof p.title!=='string'||!isDate(p.startOn)||p.currency!=='USD'||!Array.isArray(p.weeks)||
    (p.status!=='pending'&&p.weeks.length!==13)||p.weeks.some(w=>!isDate(w.startOn)||!isDate(w.endOn)||
      ![w.openingCents,w.inflowCents,w.outflowCents,w.endingCents].every(isCents)))throw Error('The dated cash forecast could not be verified. Refresh to try again.');
  return raw;
}
function WeekTable({plan}){
  if(!plan.weeks.length)return null;
  return <div className="cash-week-scroll" tabIndex="0" role="region" aria-label="Weekly cash balances">
    <table aria-label="13-week cash forecast"><thead><tr>{['Week','Dates','Opening cash','Cash in','Cash out','Ending cash'].map(k=><th key={k} scope="col">{k}</th>)}</tr></thead>
      <tbody>{plan.weeks.map((w,i)=><tr key={w.startOn}><th scope="row">{i+1}</th><td>{w.startOn} – {w.endOn}</td>
        {[w.openingCents,w.inflowCents,w.outflowCents,w.endingCents].map((amount,j)=><td key={j}>{showCents(amount)}</td>)}</tr>)}</tbody>
    </table></div>;
}
export function ForecastValue({name,value}){
  if(value==null)return <>—</>;
  if(Array.isArray(value))return value.length?<ol>{value.map((item,i)=><li key={i}><ForecastValue name={name} value={item}/></li>)}</ol>:<>None</>;
  if(typeof value==='object')return <dl className="cash-values">{Object.entries(value).filter(([k])=>k!=='weeks').map(([k,v])=>
    <React.Fragment key={k}><dt>{words(k).replace(/ cents$/i,'')}</dt><dd><ForecastValue name={k} value={v}/></dd></React.Fragment>)}</dl>;
  if(/Cents$/.test(name)&&isCents(value))return <>{showCents(value)}</>;
  return <>{typeof value==='boolean'?(value?'Yes':'No'):String(value)}</>;
}
function ForecastForm({api,ctx,jobs,definition,plan,history,onFailure,onSaved,onConflict,onLock}){
  const [values,setValues]=useState({});
  const op=useAmendmentAction({api,ctx,path:cashPath,onFailure});
  useEffect(()=>{onLock(op.locked);return ()=>onLock(false);},[op.locked,onLock]);
  function submit(e){
    e.preventDefault();
    op.commit(()=>{
      const data={};
      for(const field of definition.fields){
        if(field.type==='document'&&values.evidenceKind==='new_company_zero'){data[field.key]=null;continue;}
        const value=values[field.key];
        if(value==null||value===''){if(field.required===false||field.optional)continue;throw Error('Complete '+field.label+'.');}
        data[field.key]=inputValue(field,value);
      }
      return {action:definition.action,...(plan?{plan:{id:plan.id,revision:plan.revision,sha256:plan.sha256}}:{}),data};
    },r=>isId(r?.event?.planId)&&r.event.action===definition.action&&isHash(r.event.sha256),
    async(r,s)=>{if(!s.aborted){setValues({});onSaved(r.event);}},onConflict);
  }
  return <form className="cash-command" aria-label={definition.title+' entry'} onSubmit={submit}><fieldset disabled={op.locked}>
    <legend>{definition.title}</legend><div className="cash-fields">{definition.fields.map(field=>
      <ForecastField key={field.key} {...{field,api,jobs,onFailure,plan,history,values,action:definition.action}} change={patch=>setValues(old=>({...old,...patch}))}/>)}</div>
    <CashEntryPreview action={definition.action} {...{values,plan}}/>
    </fieldset>{op.error&&<p role="alert">{op.error}</p>}<button type="submit" className="button primary" disabled={op.busy}>
    {op.uncertain?'Retry same forecast entry':definition.title}</button></form>;
}
function PlanPicker({api,onFailure,selected,current,onSelect,refreshKey,disabled}){
  const page=useInventoryPage(api,cashPath,r=>r.items,onFailure);
  const [query,setQuery]=useState('');
  const search=useCashSearch(api,cashPath,onFailure);
  const summaries=search.query?search.items:page.items;
  return <div><label>Find forecasts by name<input type="search" value={query} disabled={disabled}
    onChange={e=>{setQuery(e.target.value);search.clear();}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();search.run(query);}}}/></label>
    <CashSearchControls {...{search,disabled}} draft={query} buttonLabel="Search all forecasts"/><label>Forecast plans<select aria-label="Forecast plans" value={selected} onChange={e=>onSelect(e.target.value)} disabled={disabled}>
    <option value="">Choose a forecast</option>
    {selected&&!summaries.some(p=>p.id===selected)&&<option value={selected}>{current?.title??'Selected forecast'}</option>}
    {summaries.map(p=><option value={p.id} key={p.id}>{p.title} · {p.startOn} · {words(p.status)}</option>)}
    </select></label>{!search.query&&<PageControls page={page} label="Load more forecasts"/>}</div>;
}
export default function CashForecastWorkspace({api,ctx,jobs,onFailure}){
  const [forms,setForms]=useState([]),[selection,select]=useState(''),[creating,setCreating]=useState(false);
  const [detail,setDetail]=useState(null),[error,setError]=useState(''),[denied,setDenied]=useState(false);
  const [version,bump]=useState(0),[action,setAction]=useState(''),[notice,setNotice]=useState(''),[locked,setLocked]=useState(false);
  const failure=useCallback(e=>{if(e.status===403){setDenied(true);setForms([]);setDetail(null);setNotice('');}else if(e.status===401)onFailure(e);},[onFailure]);
  useEffect(()=>{const abort=new AbortController();setError('');
    api.request(cashPath+'/forms',{signal:abort.signal}).then(r=>{
      if(!Array.isArray(r.forms)||r.forms.some(f=>!f.action||!f.title||!Array.isArray(f.fields)))throw Error('Forecast actions could not be read.');
      if(!abort.signal.aborted)setForms(r.forms);
    }).catch(e=>{if(!abort.signal.aborted){setError(e.message);failure(e);}});return ()=>abort.abort();
  },[api,failure,version]);
  useEffect(()=>{if(!selection||denied)return;const abort=new AbortController();
    api.request(cashPath+'/'+selection,{signal:abort.signal}).then(r=>{
      const record=verifiedPlan(r,selection);if(!abort.signal.aborted)setDetail(record);
    }).catch(e=>{if(!abort.signal.aborted){setDetail(null);setError(e.message);failure(e);}});
    return ()=>abort.abort();
  },[api,selection,version,denied,failure]);
  function open(id){select(id);setDetail(null);setCreating(false);setNotice('');setError('');setAction('');}
  function refresh(){setDetail(null);setError('');bump(v=>v+1);}
  function saved(event){open(event.planId);setNotice('Saved forecast edition '+event.revision+'.');bump(v=>v+1);}
  const plan=detail?.plan;
  const eligible=forms.filter(f=>f.action!=='propose_opening'&&(plan?.status==='pending'?f.action==='approve_opening':f.action!=='approve_opening'));
  const definition=creating?forms.find(f=>f.action==='propose_opening'):plan?(eligible.find(f=>f.action===action)??eligible[0]):null;
  if(denied)return <p role="alert" className="protected-notice">This account needs financial access to the full legal entity to open its cash forecasts.</p>;
  return <section className="card padded cash-forecast" aria-label="Cash forecast planning">
    <div className="cash-toolbar"><PlanPicker key={version} {...{api,onFailure:failure,selected:selection,current:plan,onSelect:open,disabled:locked}}/>
      {forms.some(f=>f.action==='propose_opening')&&<button className="button secondary" disabled={locked} onClick={()=>{open('');setCreating(true);}}>New forecast</button>}
      <button className="text-button" disabled={locked} onClick={refresh}>Refresh forecasts</button></div>
    {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}
    {selection&&!plan&&!error&&<p role="status">Loading forecast…</p>}
    {plan&&<><h2>{plan.title}</h2>{(plan.accountReference??detail.history[0]?.data?.accountReference)&&<p>Cash account · {plan.accountReference??detail.history[0].data.accountReference}</p>}<p>{words(plan.status)} · USD · Starts {plan.startOn}</p>
      {plan.status==='pending'&&<div><h3>Opening observation for review</h3><ForecastValue name="opening" value={detail.latest?.data}/></div>}
      <CashPlanOrigin plan={plan} onOpen={open}/><WeekTable plan={plan}/>{plan.status!=='pending'&&<CashPlanDetails {...{detail,api,forms,onFailure:failure}}/>}</>}
    {plan&&eligible.length>0&&<label>Forecast action<select aria-label="Forecast action" value={definition?.action??''}
      disabled={locked} onChange={e=>setAction(e.target.value)}>{eligible.map(f=><option key={f.action} value={f.action}>{f.title}</option>)}</select></label>}
    {definition&&<ForecastForm key={(plan?.id??'new')+':'+(plan?.revision??0)+':'+definition.action} {...{api,ctx,jobs,definition,plan,history:detail?.history??[],onFailure:failure,onSaved:saved,onLock:setLocked,onConflict:refresh}}/>}
    {detail?.latest&&plan?.status!=='pending'&&<details><summary>Latest forecast entry</summary><ForecastValue name="entry" value={detail.latest.data}/>
      <ForecastValue name="result" value={detail.latest.result}/></details>}
    {!selection&&!creating&&!error&&<p>Choose a saved forecast or start a new one with an opening cash observation.</p>}
  </section>;
}
