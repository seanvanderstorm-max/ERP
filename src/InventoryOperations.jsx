import React,{useEffect,useState} from 'react';
import {useAmendmentAction} from './useAmendmentAction.mjs';
import ReconciliationVerification from './ReconciliationVerification.jsx';
import ServiceCostFields from './ServiceCostFields.jsx';
import {AgreementEvidence,FundingChoice} from './AgreementEvidenceFields.jsx';
import AssetEvidenceChoice from './AssetEvidenceChoice.jsx';
import EquipmentReturnChoice from './EquipmentReturnChoice.jsx';
import EquipmentRegister from './EquipmentRegister.jsx';
import EquipmentAssetChoice from './EquipmentAssetChoice.jsx';
import EquipmentReadViews from './EquipmentReadViews.jsx';
import WeightedReceiptChoices from './WeightedReceiptChoices.jsx';
import InventoryPayableChoice from './InventoryPayableChoice.jsx';
import {dollarsToCents} from './lib/inventory-money.mjs';
import {MaterialPlanChoice,MaterialWorkPackage} from './MaterialPlanFields.jsx';
import EquipmentVendorChoice from './EquipmentVendorChoice.jsx';
import {RetainedInventoryEdition,TransferEvidenceContext} from './TransferEvidence.jsx';
import FieldScanEntry from './FieldScanEntry.jsx';
import InventoryReadReports from './InventoryReadReports.jsx';
import InventoryJobChoice from './InventoryJobChoice.jsx';
import InventoryReceiptLine from './InventoryReceiptLine.jsx';
import InventoryOperationSource,{checkedOperation as checkedEvent,OperationResult} from './InventoryOperationSource.jsx';
import {InventoryMemberChoice,InventoryStockChoice,PageControls,useInventoryPage} from './InventoryChoices.jsx';

function Form({api,ctx,onFailure,branch,base,definition,onSaved}){
  const [values,setValues]=useState({}),[entryNumber,setEntryNumber]=useState(0);
  const op=useAmendmentAction({api,ctx,onFailure,path:base});
  const change=patch=>setValues(previous=>{
    if(!definition.fields.some(f=>f.type==='service_profit_ticket'))return {...previous,...patch};
    const reset='jobId' in patch?{ticket:null,serviceCost:undefined,handoff:null,equipmentLine:null}:'handoff' in patch?{equipmentLine:null}:{};
    return {...previous,...reset,...patch};
  });
  const pinSource=definition.fields.some(f=>f.key==='sourceRevision')&&definition.fields.some(f=>f.key==='sourceSha256');
  function submit(e){
    e.preventDefault();
    op.commit(()=>{
      const data={};
      for(const f of definition.fields){
        const v=values[f.key];
        if(f.type==='cursor'){data[f.key]=v??'';continue;}
        if(f.type==='service_cost'&&v===null){data[f.key]=null;continue;}
        if(v==null||v===''){if(f.required!==false)throw Error('Complete '+f.label+'.');continue;}
        data[f.key]=f.type==='signed-money'&&String(v).startsWith('-')?String(-BigInt(dollarsToCents(String(v).slice(1)))):['money','signed-money'].includes(f.type)?dollarsToCents(v):f.type==='integer'?Number(v):typeof v==='string'?v.trim():v;
      }
      return {action:definition.action,data};
    },(r,cmd)=>r?.event?.action===cmd.action&&r.event.branchId===branch,async(r,s)=>{
      await checkedEvent(r.event,branch);
      if(!s.aborted){onSaved(r.event);setValues({});setEntryNumber(n=>n+1);}
    });
  }
  return <form className="stock-entry" onSubmit={submit} aria-label={definition.title+' entry'}><fieldset key={entryNumber} disabled={op.locked}>
    <legend>{definition.title}</legend><div className="stock-fields">{definition.fields.map(f=>{
      if(pinSource&&['sourceRevision','sourceSha256'].includes(f.key))return null;
      if(f.type==='stock')return <InventoryStockChoice key={f.key} {...{api,onFailure,branch,field:f,form:values,onChange:change,pinSource}}/>;
      if(f.type==='member')return <InventoryMemberChoice key={f.key} {...{api,onFailure,base,field:f,value:values[f.key],onChange:change}}/>;
      if(f.type==='receiptLine')return <InventoryReceiptLine key={f.key} {...{api,onFailure,branch,base,field:f,value:values[f.key],onChange:change}}/>;
      if(f.type==='job')return <InventoryJobChoice key={f.key} {...{api,onFailure,branch,base,field:f,value:values[f.key],onChange:change}}/>;
      if(f.type==='cursor')return <label key={f.key}>{f.label} (optional)<input value={values[f.key]??''} onChange={e=>change({[f.key]:e.target.value.trim()})}/></label>;
      if(f.type==='vendor'||f.type==='equipment_vendor')return <EquipmentVendorChoice key={f.key} {...{api,onFailure,branch,base,field:f,value:values[f.key],onChange:change}}/>;
      if(f.type==='production_plan')return <MaterialPlanChoice key={f.key} {...{api,onFailure,branch,field:f,value:values[f.key],onChange:change}}/>;
      if(f.type==='work_package')return <MaterialWorkPackage key={f.key} {...{api,onFailure,form:values,field:f,value:values[f.key],onChange:change}}/>;
      if(f.type==='payable-bill'||f.type==='payable-credit')return <InventoryPayableChoice key={f.key} {...{api,onFailure,branch,base,field:f,value:values[f.key],onChange:change}}/>;
      if(f.type==='weighted-receipts')return <WeightedReceiptChoices key={f.key} {...{api,onFailure,branch,base,field:f,value:values[f.key],onChange:change}}/>;
      if(f.type==='operation'&&f.referenceActions?.length===1&&f.referenceActions[0]==='register_equipment')return <EquipmentAssetChoice key={f.key} {...{api,branch,onFailure,label:f.label,required:f.required!==false}} value={values[f.key]?.recordId} onPick={pin=>change({[f.key]:pin})}/>;
      if(f.type==='equipment_interval')return <EquipmentReturnChoice key={f.key} {...{api,onFailure,branch,field:f,form:values,value:values[f.key],onChange:change}}/>;
      if(f.type==='asset_document')return <AssetEvidenceChoice key={f.key} {...{api,onFailure,branch,base,field:f,form:values,value:values[f.key],onChange:change}}/>;
      if(f.type==='section_agreement'||f.type==='section_visit')return <AgreementEvidence key={f.key} {...{api,onFailure,base,field:f,value:values[f.key],onChange:change}}/>;
      if(f.type==='cash_allocation')return <FundingChoice key={f.key} {...{api,onFailure,field:f,value:values[f.key],onChange:change}}/>;
      if(['service_profit_ticket','service_cost','equipment_cost_line'].includes(f.type))return <ServiceCostFields key={f.key} {...{api,onFailure,branch,base,field:f,form:values,value:values[f.key],onChange:change}}/>;
      if(f.type==='operation')return <InventoryOperationSource key={f.key} {...{api,onFailure,branch,base,field:f,value:values[f.key],onChange:change}}/>;
      if(f.type==='select'||f.type==='choice')return <label key={f.key}>{f.label}<select aria-label={f.label} required={f.required!==false} value={values[f.key]??''} onChange={e=>change({[f.key]:e.target.value})}>
        <option value="">Select an option</option>{(f.choices??f.options??[]).map(o=><option key={o} value={o}>{o.replaceAll('_',' ')}</option>)}</select></label>;
      if(f.type==='textarea')return <label key={f.key}>{f.label}<textarea rows="3" required={f.required!==false} value={values[f.key]??''} onChange={e=>change({[f.key]:e.target.value})}/></label>;
      return <label key={f.key}>{f.label}<input type={f.type==='date'?'date':f.type==='integer'?'number':'text'}
        required={f.required!==false} min={f.min} max={f.max} maxLength={f.maxLength} value={values[f.key]??''} onChange={e=>change({[f.key]:e.target.value})}/></label>;
    })}</div></fieldset>
    {op.error&&<p role="alert" className="stock-error">{op.error}</p>}
    <button className="button primary" disabled={op.busy}>{op.uncertain?'Retry same operation':definition.title}</button></form>;
}
function DifferenceEvidence({event}){
  if(event.action!=='explain_stock_control_difference')return null;
  return <div><RetainedInventoryEdition source={event.result.control} title="Open external control observation" group="Verified external control"/>
    <RetainedInventoryEdition source={event.result.movement} title="Open stock movement" group="Verified stock movement" includeResult/></div>;
}
function Activity({api,branch,base,onFailure}){
  const [detail,setDetail]=useState(null),[detailError,setError]=useState('');
  const [openId,setOpenId]=useState(null);
  const page=useInventoryPage(api,base,async raw=>{
    if(!Array.isArray(raw.items))throw Error('The inventory activity list could not be verified.');
    return Promise.all(raw.items.map(e=>checkedEvent(e,branch)));
  },onFailure);
  useEffect(()=>{if(!openId)return;
    const c=new AbortController();setDetail(null);setError('');
    (async()=>{
      const r=await api.request(base+'/'+openId,{signal:c.signal});
      const events=await Promise.all(r.items.map(e=>checkedEvent(e,branch)));
      if(!events.length||events.some(e=>e.recordId!==openId)||events.at(-1).sha256!==r.latest?.sha256)throw Error('The recorded inventory history could not be verified.');
      if(!c.signal.aborted)setDetail(events);
    })().catch(e=>{if(!c.signal.aborted){setError(e.message);if(e.status===401||e.status===403)onFailure?.(e);}});
    return ()=>c.abort();
  },[api,base,openId]);
  return <section aria-label="Inventory activity"><h4>Inventory activity</h4>
    <button type="button" className="text-button" disabled={page.busy} onClick={()=>{setOpenId(null);page.refresh();}}>Refresh activity</button>
    {!page.busy&&!page.error&&!page.items.length&&<p>No inventory operations recorded.</p>}
    <ul className="stock-history">{page.items.map(e=><li key={e.recordId}>
      <span>{e.action.replaceAll('_',' ')} · {e.status} · {new Date(e.createdAt).toLocaleDateString()}</span>
      <button type="button" className="text-button" onClick={()=>setOpenId(e.recordId)}>Open operation</button></li>)}</ul>
    <PageControls page={page} label="Load more operations"/>{detailError&&<p role="alert">{detailError}</p>}
    {openId&&detail&&<div aria-label="Operation history" role="group"><h5>Operation history</h5>
      {detail.map(e=><div key={e.id}><p>{e.action.replaceAll('_',' ')} · {e.status} · {new Date(e.createdAt).toLocaleString()}</p>
        <OperationResult value={e.result}/><ReconciliationVerification key={e.sha256} {...{api,onFailure,base,branch,event:e}}/><DifferenceEvidence event={e}/></div>)}
      <button type="button" className="text-button" onClick={()=>setOpenId(null)}>Close operation</button></div>}</section>;
}
function Panel({api,ctx,onFailure,branch}){
  const base='/v1/branches/'+branch+'/inventory-operations';
  const [forms,setForms]=useState([]),[action,setAction]=useState(''),[error,setError]=useState(''),[receipt,setReceipt]=useState(null);
  useEffect(()=>{const c=new AbortController();
    api.request(base+'/forms',{signal:c.signal}).then(r=>{
      if(!Array.isArray(r.forms)||r.forms.some(f=>typeof f.action!=='string'||typeof f.title!=='string'||!Array.isArray(f.fields)))throw Error('Inventory actions could not be loaded.');
      if(!c.signal.aborted){setForms(r.forms);setAction(r.forms[0]?.action??'');}
    }).catch(e=>{if(!c.signal.aborted){setError(e.message);if(e.status===401||e.status===403)onFailure?.(e);}});
    return ()=>c.abort();
  },[api,base]);
  const definition=forms.find(f=>f.action===action);
  const [filter,setFilter]=useState('');
  const words=filter.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matching=forms.filter(f=>{
    const text=[f.title,f.action.replaceAll('_',' '),...f.fields.map(field=>field.label)].join(' ').toLowerCase();
    return words.every(word=>text.includes(word));
  });
  const Entry=action==='replay_field_scan'?FieldScanEntry:Form;
  return <TransferEvidenceContext.Provider value={{api,base,branch,onFailure,verify:checkedEvent,Details:OperationResult}}><section aria-label="Inventory operations">{error&&<p role="alert">{error}</p>}
    {forms.length>1&&<label>Find an inventory action<input type="search" aria-label="Find an inventory action" value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Search actions"/></label>}
    {filter&&!matching.length&&<p role="status">No actions match your search.</p>}
    {forms.length>0&&<label>Inventory action<select aria-label="Inventory action" value={action} onChange={e=>{setAction(e.target.value);setReceipt(null);}}>
      {definition&&!matching.includes(definition)&&<optgroup label="Current action"><option value={action}>{definition.title}</option></optgroup>}
      {matching.map(f=><option key={f.action} value={f.action}>{f.title}</option>)}</select></label>}
    {definition&&<Entry key={branch+definition.action} {...{api,ctx,onFailure,branch,base,definition,onSaved:setReceipt}}/>}
    {receipt&&<div role="group" aria-label="Saved operation result"><p role="status">Saved · {receipt.status}</p><OperationResult value={receipt.result}/><ReconciliationVerification key={receipt.sha256} {...{api,onFailure,base,branch,event:receipt}}/><DifferenceEvidence event={receipt}/></div>}
    <InventoryReadReports {...{api,onFailure,branch,base}}/>
    <EquipmentRegister {...{api,onFailure,branch}}/><EquipmentReadViews {...{api,onFailure,branch,ctx}}/>
    <Activity key={receipt?.sha256??branch} {...{api,branch,base,onFailure}}/></section></TransferEvidenceContext.Provider>;
}
export default function InventoryOperations(props){
  const [open,setOpen]=useState(false);
  return <><button className="button secondary" type="button" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>Inventory operations</button>
    {open&&<Panel {...props}/>}</>;
}
