import React,{useState} from 'react';
import {showCents} from './lib/inventory-money.mjs';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
import {CashSearchControls,useCashSearch} from './CashPagedSearch.jsx';
import {digest,groupPath,human,uuid} from './GroupReportingFields.jsx';

export default function GroupExchangePicker({field,api,detail,value,onChange,onFailure}){
  const [filter,setFilter]=useState('');
  const path=groupPath+'/inbox';
  const page=useInventoryPage(api,path,r=>r.items,onFailure);
  const search=useCashSearch(api,path,onFailure);
  const allowed=field.choices??[];
  const rows=(search.query?search.items:page.items).filter(r=>(!allowed.length||allowed.includes(r.kind))&&
    (!['seller','buyer'].includes(field.key)||r.payload?.side===field.key)&&
    (!r.toWorkbookId||r.toWorkbookId===detail?.workbook?.id));
  const chosen=rows.find(r=>r.id===value?.id);
  return <div><label>Find addressed records<input type="search" value={filter} onChange={e=>{setFilter(e.target.value);search.clear();onChange(null);}}/></label>
    <CashSearchControls search={search} draft={filter} buttonLabel="Search addressed records"/>
    <label>{field.label}<select aria-label={field.label} value={chosen?.id??''} required={!field.optional} onChange={e=>{
      const row=rows.find(x=>x.id===e.target.value);onChange(row&&uuid(row.id)&&digest(row.sha256)?{id:row.id,sha256:row.sha256}:null);
    }}><option value="">Choose an addressed record</option>{rows.map(row=><option key={row.id} value={row.id}>{row.label} · {human(row.kind)}</option>)}</select></label>
    {!search.query&&<PageControls page={page} label="Load more addressed records"/>}
    {chosen?.payload?.amountCents!=null&&<p>{chosen.payload.reference} · {human(chosen.payload.side)} · {showCents(chosen.payload.amountCents)} · {chosen.payload.date}</p>}
    {chosen&&<dl className="group-facts"><dt>Sending entity</dt><dd>{chosen.fromEntityId}</dd><dt>Record fingerprint</dt><dd>{chosen.sha256}</dd></dl>}</div>;
}
