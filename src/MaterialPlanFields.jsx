import React,{useState,useEffect} from 'react';
import {PageControls,useInventoryPage} from './InventoryChoices.jsx';
import {handoffReportHash} from './lib/retained-report-hash.mjs';

export function MaterialPlanChoice({api,onFailure,branch,field,value,onChange}){
  const page=useInventoryPage(api,'/v1/production?kind=plan',r=>{
    if(!Array.isArray(r.records))throw Error('The production plans could not be loaded.');
    return {items:r.records.filter(p=>p.branchId===branch&&p.state==='approved'),next:r.nextCursor};
  },onFailure);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  async function select(id){
    onChange({[field.key]:null,workPackage:''});setError('');
    if(!id)return;
    setBusy(true);
    try{
      const detail=await api.request('/v1/production/'+id),s=detail.effectiveRecord;
      if(detail.state!=='approved'||s?.id!==id||s.branchId!==branch||s.state!=='approved')throw Error('Choose a current approved production plan.');
      const sha256=await handoffReportHash(s);onChange({[field.key]:{id,revision:s.revision,sha256},workPackage:''});
    }catch(e){setError(e.message);if(e.status===401||e.status===403)onFailure?.(e);}finally{setBusy(false);}
  }
  return <div><label>{field.label}<select required aria-label={field.label} disabled={busy} value={value?.id??''} onChange={e=>select(e.target.value)}>
    <option value="">Select a crew plan</option>{page.items.map(p=><option key={p.id} value={p.id}>{p.data.title} · Edition {p.revision}</option>)}</select></label>
    {error&&<p role="alert">{error}</p>}<PageControls page={page} label="Load more crew plans"/></div>;
}
export function MaterialWorkPackage({api,onFailure,form,field,value,onChange}){
  const [choices,setChoices]=useState([]),[error,setError]=useState(''),p=form.plan;
  useEffect(()=>{
    const ctrl=new AbortController();setChoices([]);setError('');
    if(p)api.request('/v1/production/'+p.id,{signal:ctrl.signal}).then(async r=>{
      const s=r.effectiveRecord;
      if(!s||s.id!==p.id||s.revision!==p.revision||await handoffReportHash(s)!==p.sha256)throw Error('The selected production plan changed. Select it again.');
      if(!ctrl.signal.aborted)setChoices(s.data.workPackages);
    }).catch(e=>{if(!ctrl.signal.aborted){setError(e.message);if(e.status===401||e.status===403)onFailure?.(e);}});
    return ()=>ctrl.abort();
  },[api,p]);
  return <div><label>{field.label}<select required aria-label={field.label} disabled={!p} value={value??''} onChange={e=>onChange({[field.key]:e.target.value})}>
    <option value="">Select a work package</option>{choices.map(w=><option key={w.key} value={w.key}>{w.title} · {w.key}</option>)}</select></label>{error&&<p role="alert">{error}</p>}</div>;
}
