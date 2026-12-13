import React,{useState} from 'react';
import InventoryReportTable from './InventoryReportTable.jsx';
import {uid} from './lib/collection-applications.mjs';
import {showCents} from './lib/inventory-money.mjs';
import {handoffReportHash} from './lib/retained-report-hash.mjs';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';

export async function checkedOperation(e,branch){
  if(!e||!uid(e.id)||!uid(e.recordId)||e.branchId!==branch||e.financialEffect!=='none'||!Number.isSafeInteger(e.revision)||e.revision<1||typeof e.status!=='string')throw Error('The inventory operation could not be verified.');
  const {sha256,...body}=e;
  if(sha256!==await handoffReportHash(body))throw Error('The inventory operation checksum did not match.');
  return e;
}
function name(e){
  const observation=e.data?.observation;
  const description=observation?observation.sourceReference+' · '+observation.usable+' usable · '+observation.countDate:e.result?.summary??e.action.replaceAll('_',' ');
  return description+' · '+e.recordId.slice(-8)+' · Edition '+e.revision;
}
function Options({api,onFailure,branch,base,field,action,status,value,onChange}){
  const filters=new URLSearchParams();if(action)filters.set('action',action);if(status)filters.set('status',status);
  const page=useInventoryPage(api,base+'?'+filters,async r=>{
    if(!Array.isArray(r.items))throw Error('The available source records could not be verified.');
    return Promise.all(r.items.map(e=>checkedOperation(e,branch)));
  },onFailure);
  return <div><label>{field.label}<select aria-label={field.label} required={field.required!==false} value={value?.recordId??''} onChange={event=>{
    const e=page.items.find(v=>v.recordId===event.target.value);
    onChange({[field.key]:e?{recordId:e.recordId,revision:e.revision,sha256:e.sha256}:null});
  }}><option value="">Select a record</option>{page.items.map(e=><option key={e.recordId} value={e.recordId}>{name(e)}</option>)}</select></label>
    <PageControls page={page} label={'Load more choices for '+field.label.toLowerCase()}/></div>;
}
export default function InventoryOperationSource(props){
  const {field,onChange}=props,actions=field.referenceActions??[],statuses=field.referenceStatuses??[];
  const [action,setAction]=useState(actions[0]??''),[status,setStatus]=useState(statuses[0]??'');
  return <div>{[[actions,action,setAction,'source type'],[statuses,status,setStatus,'source status']].map(([list,value,set,label])=>list.length>1&&
    <label key={label}>{field.label} {label}<select aria-label={field.label+' '+label} value={value} onChange={e=>{set(e.target.value);onChange({[field.key]:null});}}>
      {list.map(s=><option key={s} value={s}>{s.replaceAll('_',' ')}</option>)}</select></label>)}
    <Options key={action+'-'+status} {...props} {...{action,status}}/></div>;
}
const pretty=k=>k.replace(/([a-z])([A-Z])/g,'$1 $2').replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());
export function OperationResult({value}){
  if(value===null||value===undefined)return '—';
  if(typeof value!=='object')return String(value);
  if(Array.isArray(value))return <ol>{value.map((v,i)=><li key={i}><OperationResult value={v}/></li>)}</ol>;
  return <dl className="stock-evidence">{Object.entries(value).map(([k,v])=><React.Fragment key={k}><dt>{pretty(k.replace(/Cents$/,''))}</dt><dd>{k.endsWith('Cents')&&typeof v==='string'?showCents(v):k==='rows'&&Array.isArray(v)?<InventoryReportTable rows={v}/>:<OperationResult value={v}/>}</dd></React.Fragment>)}</dl>;
}
