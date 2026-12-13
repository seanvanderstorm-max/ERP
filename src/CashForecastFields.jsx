import React,{useState} from 'react';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
import {dollarsToCents} from './lib/inventory-money.mjs';
import CashSourcePicker from './CashSourcePicker.jsx';
import CashLinePicker from './CashLinePicker.jsx';
import CashEventChoice from './CashEventChoice.jsx';
import CashBankChoice from './CashBankChoice.jsx';

export const cashPath='/v1/cash-forecasts';
export const words=value=>String(value??'').replace(/([a-z])([A-Z])/g,'$1 $2').replaceAll('_',' ').trim();
export function inputValue(field,value){
  if(field.type==='cents'){
    const text=String(value??'').trim();
    return text.startsWith('-')?String(-BigInt(dollarsToCents(text.slice(1)))):dollarsToCents(text);
  }
  if(field.type==='integer'){
    const text=String(value??'').trim();
    if(!/^-?\d+$/.test(text)||!Number.isSafeInteger(Number(text)))throw Error('Enter a whole number for '+field.label+'.');
    return Number(text);
  }
  return typeof value==='string'?value.trim():value;
}

function DocumentEditions({api,onFailure,jobId,value,onChange}){
  const [doc,setDoc]=useState('');
  const page=useInventoryPage(api,cashPath+'/sources?'+new URLSearchParams({kind:'document',jobId}),r=>r.items,onFailure);
  const documents=[...new Map(page.items.map(row=>[row.documentId,row])).values()];
  const versions=page.items.filter(row=>row.documentId===doc);
  return <>
    <label>Supporting document<select value={doc} required onChange={e=>{setDoc(e.target.value);onChange(null);}}>
      <option value="">Choose a document</option>{documents.map(row=><option key={row.documentId} value={row.documentId}>{row.label||row.documentId}</option>)}
    </select></label>
    {doc&&<label>Document version<select required value={value?.versionId??''} onChange={e=>{
      const row=versions.find(item=>item.versionId===e.target.value);
      onChange(row?{jobId,documentId:doc,versionId:row.versionId,sha256:row.sha256}:null);
    }}><option value="">Choose a version</option>{versions.map(row=><option key={row.versionId} value={row.versionId}>{row.label} · {row.sha256.slice(0,12)}</option>)}</select></label>}
    <PageControls page={page} label="Load more evidence"/>
  </>;
}
function EvidenceField({api,onFailure,jobs,value,onChange}){
  const [jobId,setJob]=useState('');
  return <div className="cash-evidence">
    <label>Supporting job<select required value={jobId} onChange={e=>{setJob(e.target.value);onChange(null);}}>
      <option value="">Choose a job</option>{jobs.map(job=><option key={job.id} value={job.id}>{job.number} · {job.name}</option>)}
    </select></label>
    {jobId&&<DocumentEditions key={jobId} {...{api,onFailure,jobId,value,onChange}}/>}
  </div>;
}

export function ForecastField({field,values,change,api,onFailure,jobs,plan,history,action}){
  const key=field.key,value=values[key]??'',update=v=>change(action==='record_weekly_actual'&&key==='weekStart'?{weekStart:v,bankReview:null,supersedes:null}:{[key]:v}),required=field.required!==false&&!field.optional;
  const label=field.label;
  if(field.type==='source')return <CashSourcePicker {...{api,onFailure,field,plan,values,jobs}} onChange={(pin,row)=>change({[key]:pin,['__source_'+key]:row??null,...(key==='authority'?{milestoneKey:'',fundingEvidence:null}:{})})}/>;
  if(field.type==='source_choice'){
    const options=values['__source_'+field.sourceField]?.[field.optionsKey]??[];
    return <label>{label}<select required={required} aria-label={label} value={value} onChange={e=>update(e.target.value)}>
      <option value="">Choose a source item</option>{options.map(row=><option key={row.key} value={row.key}>{row.label??row.key}</option>)}</select></label>;
  }
  if(field.type==='line')return <CashLinePicker {...{plan,field,value}} onChange={v=>change({[key]:v,...(key==='line'&&'promise' in values?{promise:null}:{})})}/>;
  if(action==='record_weekly_actual'&&key==='statement'&&values.sourceKind!=='private_statement')return null;
  if(action==='record_weekly_actual'&&values.sourceKind==='accepted_bank_review'&&['openingCents','inflowCents','outflowCents','closingCents'].includes(key))return null;
  if(field.type==='bank-review')return values.sourceKind==='accepted_bank_review'?<CashBankChoice key={values.weekStart} {...{api,onFailure,field,value,weekStart:values.weekStart}} onChange={update}/>:null;
  if(field.type==='cash-event')return <CashEventChoice {...{field,history,value}} onChange={update}/>;
  if(field.type==='document'){
    if(values.evidenceKind==='new_company_zero')return null;
    if(key==='fundingEvidence'&&values.authority?.jobId)return <DocumentEditions key={values.authority.jobId} {...{api,onFailure,jobId:values.authority.jobId,value}} onChange={update}/>;
    return <EvidenceField {...{api,onFailure,jobs,value}} onChange={update}/>;
  }
  if(field.type==='select')return <label>{label}<select aria-label={label} required={required} value={value}
    onChange={e=>change(key==='sourceKind'?{[key]:e.target.value,bankReview:null,statement:null,openingCents:'',closingCents:'',inflowCents:'',outflowCents:''}:key==='evidenceKind'?{[key]:e.target.value,evidence:null}:{[key]:e.target.value})}><option value="">Choose an option</option>
    {field.choices.map(choice=><option value={choice} key={choice}>{words(choice)}</option>)}</select></label>;
  if(field.type==='textarea')return <label>{label}<textarea aria-label={label} required={required} value={value}
    maxLength={field.maxLength} rows={3} onChange={e=>update(e.target.value)}/></label>;
  return <label>{label}<input required={required} aria-label={label} type={field.type==='date'?'date':field.type==='integer'?'number':'text'}
    value={value} inputMode={field.type==='cents'?'decimal':undefined} placeholder={field.type==='cents'?'0.00':undefined}
    min={field.min} max={field.max} maxLength={field.maxLength} onChange={e=>update(e.target.value)}/></label>;
}
