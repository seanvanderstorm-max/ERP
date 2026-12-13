import React,{useEffect,useState} from 'react';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
import {CashSearchControls,useCashSearch} from './CashPagedSearch.jsx';
import {groupPath,uuid,digest} from './GroupReportingFields.jsx';
import {GroupTable} from './GroupTables.jsx';

export default function BudgetSealedMonth({field,value,change,api,onFailure}){
  const [book,choose]=useState(''),[detail,setDetail]=useState(null),[error,setError]=useState(''),[query,setQuery]=useState('');
  const page=useInventoryPage(api,groupPath,r=>r.items,onFailure);
  const search=useCashSearch(api,groupPath,onFailure);
  const rows=(search.query?search.items:page.items).filter(w=>w.kind==='group');
  useEffect(()=>{setDetail(null);setError('');if(!book)return;const ctl=new AbortController();
    api.request(groupPath+'/'+book,{signal:ctl.signal}).then(r=>{
      if(r?.workbook?.id!==book||!Array.isArray(r.history)||!digest(r.workbook.sha256)||r.history.at(-1)?.sha256!==r.workbook.sha256)throw Error('Could not verify the reporting workbook.');
      if(!ctl.signal.aborted)setDetail(r);
    }).catch(e=>{if(!ctl.signal.aborted){setError(e.message);if([401,403].includes(e.status))onFailure(e);}});
    return ()=>ctl.abort();
  },[api,book,onFailure]);
  const seals=(detail?.history??[]).filter(e=>e.action==='seal_group_close'&&uuid(e.workbookId)&&digest(e.sha256)).reverse();
  return <div><label>Find reporting workbooks<input type="search" value={query} onChange={e=>{setQuery(e.target.value);search.clear();}}/></label>
    <CashSearchControls search={search} disabled={false} draft={query} buttonLabel="Search reporting workbooks"/>
    <label>Reporting workbook<select aria-label="Reporting workbook" required value={book} onChange={e=>{choose(e.target.value);change(null);}}>
      <option value="">Choose a company reporting period</option>{book&&!rows.some(w=>w.id===book)&&<option value={book}>{detail?.workbook?.title??'Selected workbook'}</option>}
      {rows.map(w=><option key={w.id} value={w.id}>{w.title} · {w.periodStart} to {w.periodEnd}</option>)}</select></label>
    {!search.query&&<PageControls page={page} label="Load more reporting workbooks"/>}
    {book&&!detail&&!error&&<p role="status">Loading sealed editions…</p>}{error&&<p role="alert">{error}</p>}
    {detail&&<label>{field.label}<select aria-label={field.label} required value={value?.sha256??''} onChange={e=>{
      const seal=seals.find(s=>s.sha256===e.target.value);
      change(seal?{id:seal.workbookId,revision:seal.revision,sha256:seal.sha256}:null);
    }}><option value="">Choose a sealed edition</option>{seals.map(s=><option key={s.sha256} value={s.sha256}>Edition {s.revision} · {s.data.reason}</option>)}</select></label>}
    {detail&&!seals.length&&<p>This reporting period has no sealed close.</p>}
  </div>;
}
export function AttachedBudgetActuals({event}){
  if(event.action!=='attach_sealed_actuals')return null;
  const r=event.result;
  return <section aria-label="Sealed actual accounts"><h4>{r.sourceTitle} · {r.month}</h4>
    <GroupTable title="Sealed actual accounts" rows={r.rows} columns={[['code','Account'],['label','Name'],['classification','Classification'],['amountCents','Actual amount']]}/>
    <small>Source close edition {r.seal.revision}</small></section>;
}
