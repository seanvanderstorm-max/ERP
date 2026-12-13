import React,{useEffect,useState} from 'react';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
import {checkedOperation} from './InventoryOperationSource.jsx';
function Docs({api,onFailure,job,field,value,onChange}){
  const base='/v1/jobs/'+job+'/documents',[id,setId]=useState('');
  const page=useInventoryPage(api,base,r=>({items:r.records,next:r.nextCursor}),onFailure);
  const current=page.items.find(d=>d.id===id);
  return <div><label>Choose file for {field.label}<select required aria-label={'Choose file for '+field.label} value={id} onChange={e=>{setId(e.target.value);onChange({[field.key]:null});}}>
    <option value="">Select a job document</option>{page.items.map(d=><option key={d.id} value={d.id}>Document {d.id.slice(-8)} · Edition {d.revision}</option>)}</select></label>
    <PageControls page={page} label="Load more job documents"/>{current&&<Versions key={id} {...{api,onFailure,base,document:current,field,value,onChange}}/>}</div>;
}
function Versions({api,onFailure,base,document,field,value,onChange}){
  const page=useInventoryPage(api,base+'/'+document.id+'/versions',r=>({items:r.records.filter(v=>v.documentId===document.id&&v.number===document.revision&&v.scanState==='clean'),next:r.nextCursor}),onFailure);
  return <div><label>{field.label}<select required aria-label={field.label} value={value?.versionId??''} onChange={e=>{
    const v=page.items.find(r=>r.id===e.target.value);onChange({[field.key]:v?{documentId:document.id,versionId:v.id,sha256:v.sha256}:null});
  }}><option value="">Select the current verified edition</option>{page.items.map(v=><option key={v.id} value={v.id}>{v.filename} · Edition {v.number}</option>)}</select></label>
    <PageControls page={page} label="Load more document editions"/></div>;
}
export default function AssetEvidenceChoice({api,base,branch,onFailure,form,...props}){
  const selected=form.book??form.disposal,[source,setSource]=useState(null),[error,setError]=useState(null);
  useEffect(()=>{
    const c=new AbortController();setSource(null);setError(null);
    if(selected)api.request(base+'/'+selected.recordId,{signal:c.signal}).then(async r=>{
      const entry=await checkedOperation(r.latest,branch);
      if(entry.sha256!==selected.sha256||entry.recordId!==selected.recordId||!entry.result.sourceJobId)throw Error('Select the current asset source to see its job documents.');
      if(!c.signal.aborted)setSource({sha256:entry.sha256,job:entry.result.sourceJobId});
    }).catch(e=>{if(!c.signal.aborted){setError({key:selected.sha256,message:e.message});if([401,403].includes(e.status))onFailure?.(e);}});
    return ()=>c.abort();
  },[api,base,branch,selected]);
  if(!selected)return <p>Select the asset record to choose its supporting document.</p>;
  if(error?.key===selected.sha256)return <p role="alert">{error.message}</p>;
  if(source?.sha256!==selected.sha256)return <p role="status">Loading job documents…</p>;
  return <Docs key={selected.sha256} {...{api,onFailure,job:source.job,...props}}/>;
}
