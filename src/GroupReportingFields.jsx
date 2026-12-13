import React from 'react';
import OpeningControlLines from './OpeningControlLines.jsx';
import {OwnershipField} from './GroupOwnership.jsx';
import {AccountHint} from './GroupReciprocals.jsx';
import {GroupEditionField} from './GroupEditionField.jsx';
import GroupAccountLines from './GroupAccountLines.jsx';
import GroupDocumentField from './GroupDocumentField.jsx';
import {MappingChoice} from './GroupMapping.jsx';
import GroupExchangePicker from './GroupExchangePicker.jsx';
import {showCents} from './lib/inventory-money.mjs';

export const groupPath='/v1/group-reporting';
export const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
export const digest=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
export const human=value=>String(value??'').replace(/([a-z])([A-Z])/g,'$1 $2').replaceAll('_',' ').trim();
export const workbookPin=workbook=>({id:workbook.id,revision:workbook.revision,sha256:workbook.sha256});
function GroupArray({name,items}){
  const [limit,more]=React.useState(25);
  return <><ul>{items.slice(0,limit).map((v,i)=><li key={i}><GroupValue name={name} value={v}/></li>)}</ul>
    {items.length>limit&&<button type="button" className="text-button" onClick={()=>more(n=>n+50)}>Show more evidence ({items.length-limit} remaining)</button>}</>;
}
export function GroupValue({name,value}){
  if(value==null||value==='')return <>—</>;
  if(Array.isArray(value))return value.length?<GroupArray name={name} items={value}/>:<>None</>;
  if(typeof value==='object')return <dl className="group-facts">{Object.entries(value).map(([key,v])=><React.Fragment key={key}>
    <dt>{human(key).replace(/ cents$/i,'')}</dt><dd><GroupValue name={key} value={v}/></dd></React.Fragment>)}</dl>;
  if(/cents$/i.test(name)&&/^-?\d+$/.test(String(value)))return <>{showCents(value)}</>;
  return <>{typeof value==='boolean'?(value?'Yes':'No'):String(value)}</>;
}
export function GroupField({field,values,change,api,detail,jobs,onFailure,definition}){
  const {key,label,type,choices}=field;
  const common={'aria-label':label,required:!field.optional,value:values[key]??'',onChange:e=>change(key,e.target.value)};
  if(type==='exchange'||type==='inbox')return <GroupExchangePicker {...{field,api,detail,onFailure,value:values[key]}} onChange={v=>change(key,v)}/>;
  if(definition.action==='map_source_account'&&['entityId','groupCode'].includes(key))return <MappingChoice {...{detail,field,value:values[key]}} onChange={v=>change(key,v)}/>;
  if(definition.action==='assess_group_ownership'){
    if(['adjustment','investmentCode','equityCode'].includes(key)&&values.treatment!=='reviewed_book_value_elimination')return null;
    if(['subsidiaryId','investmentCode','equityCode'].includes(key))return <OwnershipField {...{detail,field,values,change}}/>;
  }
  if(type==='opening_items'||type==='opening_cash_items')return <OpeningControlLines {...{field,definition,values,change}}/>;
  if(type==='document')return definition.action==='prepare_entity_balance'&&values.evidenceKind!=='private_document'?null:<GroupDocumentField {...{field,api,jobs,onFailure,value:values[key]}} onChange={v=>change(key,v)}/>;
  if(type==='rows')return definition.action==='prepare_entity_balance'&&values.evidenceKind!=='private_document'?null:<GroupAccountLines {...{field}} accounts={definition.action==='propose_adjustment'?detail.workbook.accounts:undefined} onChange={v=>change(key,v)}/>;
  if(type==='edition')return <GroupEditionField {...{field,detail,value:values[key]}} onChange={v=>change(key,v)}/>;
  if(['declare_intercompany','record_settlement'].includes(definition.action)&&['peerEntityId','positionCode','activityCode'].includes(key))return <AccountHint {...{field,detail,value:values[key]}} onChange={v=>change(key,v)}/>;
  if(type==='cents')return <label>{label}<input {...common} type="text" inputMode="decimal" placeholder="0.00"/><small>USD</small></label>;
  if(definition.action==='trace_group_account'&&key==='accountCode'){
    const selected=detail.history.find(e=>e.sha256===values.trial?.sha256);
    return <label>{label}<select {...common}><option value="">Choose an account from the selected trial balance</option>
      {(selected?.result.report?.rows??[]).map(r=><option key={r.code} value={r.code}>{r.code} · {r.label}</option>)}</select></label>;
  }
  if(key==='ownershipBps')return <label>{label}<select {...common}><option value="">Choose direct ownership</option>
    <option value="10000">100% directly owned</option></select></label>;
  if(type==='textarea')return <label>{label}<textarea {...common} rows={3} maxLength={field.maxLength}/></label>;
  if(type==='select')return <label>{label}<select {...common}><option value="">Choose an option</option>
    {choices.map(v=><option key={v} value={v}>{human(v)}</option>)}</select></label>;
  if(!['date','text','uuid','integer','cents'].includes(type))return <p role="alert">Refresh to load the current input for {label}.</p>;
  return <label>{label}<input {...common} type={type==='date'?'date':'text'} inputMode={type==='integer'?'numeric':undefined} maxLength={field.maxLength}/></label>;
}
