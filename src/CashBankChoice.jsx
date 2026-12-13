import React from 'react';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
import {cashPath} from './CashForecastFields.jsx';

export default function CashBankChoice({api,onFailure,field,value,onChange,weekStart}){
  const page=useInventoryPage(api,cashPath+'/bank-review-sources'+(weekStart?'?'+new URLSearchParams({weekStart}):''),r=>r.items,onFailure);
  return <div><label>{field.label}<select aria-label={field.label} required value={value?.id??''} onChange={e=>{
    const row=page.items.find(item=>(item.pin?.id??item.id)===e.target.value);
    const p=row?.pin??row?.source??row;
    onChange(p?{id:p.id,versionId:p.versionId,sha256:p.sha256}:null);
  }}><option value="">Choose an accepted bank review</option>{page.items.map(row=>{
    const key=row.pin?.id??row.id;
    return <option key={key} value={key}>{row.label??(row.accountLabel+' · '+row.startsOn+' – '+row.endsOn)}</option>;
  })}</select></label><PageControls page={page} label="Load more accepted bank reviews"/></div>;
}
