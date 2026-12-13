import React,{useEffect,useState} from 'react';
import {checkedCountPage,countPath} from './lib/physical-stock-counts.mjs';
import {uid} from './lib/collection-applications.mjs';
import {promiseDay} from './lib/collection-promise-as-of.mjs';

export function useInventoryPage(api,path,decode,onFailure,cursorKey='afterId'){
  const [page,setPage]=useState({items:[],next:null,busy:true,error:''}),[request,setRequest]=useState({after:null,nonce:0});
  useEffect(()=>{
    const ctrl=new AbortController(),q=new URLSearchParams({limit:'50'});
    if(request.after)q.set(cursorKey,request.after);
    setPage(old=>({...old,busy:true,error:''}));
    (async()=>{
      const raw=await api.request(path+(path.includes('?')?'&':'?')+q,{signal:ctrl.signal});
      const decoded=await decode(raw),items=Array.isArray(decoded)?decoded:decoded.items,next=Array.isArray(decoded)?raw.nextAfterId:decoded.next;
      const invalidCursor=cursorKey==='beforeNumber'
        ?!Number.isSafeInteger(next)||next<=0||request.after&&next>=request.after
        :!uid(next)||request.after&&next<=request.after;
      if(!Array.isArray(items)||next!==null&&invalidCursor)throw Error('The inventory list returned an invalid page.');
      if(!ctrl.signal.aborted)setPage(old=>({items:request.after?[...old.items,...items]:items,next,busy:false,error:''}));
    })().catch(e=>{if(!ctrl.signal.aborted){setPage(old=>({...old,busy:false,error:e.message}));if(e.status===401||e.status===403)onFailure?.(e);}});
    return ()=>ctrl.abort();
  },[api,path,request,cursorKey]);
  return {...page,more:()=>setRequest({after:page.next,nonce:0}),refresh:()=>setRequest({after:null,nonce:request.nonce+1}),
    retry:()=>setRequest({...request,nonce:request.nonce+1})};
}
export function PageControls({page,label}){
  return <>{page.error&&<p className="stock-error" role="alert">{page.error} <button type="button" className="text-button" onClick={page.retry}>Retry</button></p>}
    {page.next&&<button type="button" className="text-button" disabled={page.busy} onClick={page.more}>{label}</button>}</>;
}
export function InventoryStockChoice({api,onFailure,branch,form,onChange,field,pinSource}){
  const day=promiseDay();
  const path=countPath(branch)+'?cutoff='+day;
  const page=useInventoryPage(api,path,async raw=>(await checkedCountPage(raw,branch,day)).items.filter(row=>row.accepted),onFailure);
  return <div><label>{field.label}<select aria-label={field.label} required value={form[field.key]??''} onChange={e=>{
    const row=page.items.find(v=>v.stockId===e.target.value);
    onChange(pinSource?{[field.key]:row?.stockId??'',sourceRevision:row?.accepted?.revision,sourceSha256:row?.accepted?.sha256}:{[field.key]:row?.stockId??''});
  }}><option value="">Select stock</option>
    {page.items.map(v=><option key={v.stockId} value={v.stockId}>{v.accepted.data.itemCode} · {v.accepted.data.location}{v.accepted.data.bin?' / '+v.accepted.data.bin:''} · {v.accepted.data.unit}</option>)}
  </select></label><PageControls page={page} label="Load more stock choices"/>
  {pinSource&&form.sourceRevision&&<small>Accepted edition {form.sourceRevision} · {page.items.find(v=>v.stockId===form[field.key])?.accepted?.data.sourceReference}</small>}</div>;
}
export function InventoryMemberChoice({api,onFailure,base,field,value,onChange}){
  const page=useInventoryPage(api,base+'/members',raw=>{
    if(!Array.isArray(raw.items)||raw.items.some(r=>!uid(r.id)||typeof r.label!=='string'))throw Error('The assigned counter choices could not be verified.');
    return raw.items;
  },onFailure);
  return <div><label>{field.label}<select aria-label={field.label} required value={value??''} onChange={e=>onChange({[field.key]:e.target.value})}>
    <option value="">Select a branch member</option>{page.items.map(r=><option key={r.id} value={r.id}>{r.label}</option>)}
    </select></label><PageControls page={page} label="Load more branch members"/></div>;
}
