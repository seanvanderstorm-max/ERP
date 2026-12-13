import React,{useEffect,useState} from 'react';
import {digest,workbookPin} from './GroupReportingFields.jsx';
import {showCents} from './lib/inventory-money.mjs';
import ReportWorkbookPicker from './ReportWorkbookPicker.jsx';

const path='/v1/operating-budgets';
export default function ManagementBudgetAttribution({api,detail,field,value,onChange,onFailure}){
  const [id,choose]=useState(''),[data,setData]=useState(null),[error,setError]=useState(''),[retry,refresh]=useState(0);
  useEffect(()=>{
    setData(null);setError('');if(!id)return;
    const ctl=new AbortController();
    api.request(path+'/'+id,{signal:ctl.signal}).then(raw=>{
      if(raw.workbook?.id!==id||!Array.isArray(raw.history)||!digest(raw.workbook.sha256)||raw.history.at(-1)?.sha256!==raw.workbook.sha256)
        throw Error('The saved budget editions could not be verified.');
      if(!ctl.signal.aborted)setData(raw);
    }).catch(e=>{if(!ctl.signal.aborted){setError(e.message);if([401,403].includes(e.status))onFailure(e);}});
    return ()=>ctl.abort();
  },[api,id,onFailure,retry]);
  const month=detail.workbook.month;
  const history=data?.history??[],close=detail.workbook.close?.seal;
  const actual=history.findLast(e=>e.action==='attach_sealed_actuals'&&e.data.month===month);
  const latestByAccount=new Map();
  for(const e of history){
    if(e.action==='attribute_actuals'&&e.data.month===month)latestByAccount.set(e.data.account,e);
  }
  const sameClose=actual&&close&&actual.data.seal.id===close.id&&actual.data.seal.sha256===close.sha256;
  const candidates=sameClose?[...latestByAccount.values()].filter(e=>e.data.distribution?.length&&e.result.actuals.sha256===actual.sha256)
    .sort((a,b)=>b.revision-a.revision):[];
  return <div>
    <ReportWorkbookPicker {...{api,path,onFailure}} label="Budget workbook" noun="budget" current={id?{id,title:data?.workbook.title}:null}
      onChange={next=>{choose(next);setData(null);onChange(null);}}/>
    {error&&<p role="alert">{error} <button type="button" className="text-button" onClick={()=>refresh(n=>n+1)}>Retry budget</button></p>}
    {data&&<label>{field.label}<select aria-label={field.label} required value={value?.sha256??''} onChange={ev=>{
      const event=candidates.find(e=>e.sha256===ev.target.value);
      onChange(event?workbookPin({id:event.workbookId,revision:event.revision,sha256:event.sha256}):null);
    }}><option value="">Choose an attributed account</option>
      {candidates.map(e=><option value={e.sha256} key={e.sha256}>{e.data.account} · {showCents(e.result.allocatedCents)} · Edition {e.revision}</option>)}</select></label>}
    {data&&!candidates.length&&<p>This budget has no current attributions tied to the statement’s sealed close for {month}.</p>}</div>;
}
