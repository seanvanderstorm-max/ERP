import React,{useEffect,useState} from 'react';
function ClosedIntervals({api,onFailure,path,equipmentId,field,value,onChange}){
  const [page,setPage]=useState({rows:[],next:null,busy:true,error:''}),[request,setRequest]=useState({before:null,attempt:0});
  useEffect(()=>{
    const c=new AbortController(),q=new URLSearchParams({limit:'50'});if(request.before!==null)q.set('beforeRevision',String(request.before));
    setPage(old=>({...old,busy:true,error:''}));
    api.request(path+'?'+q,{signal:c.signal}).then(r=>{
      const rows=r.items,next=r.nextBeforeRevision;
      if(!Array.isArray(rows)||rows.some(v=>v.recordId!==equipmentId||!Number.isInteger(v.revision)||!/^[0-9a-f]{64}$/.test(v.sha256))||
        next!==null&&(!Number.isInteger(next)||next<=0||request.before!==null&&next>=request.before))throw Error('The custody interval list could not be verified.');
      if(!c.signal.aborted)setPage(old=>({rows:request.before===null?rows:[...old.rows,...rows],next,busy:false,error:''}));
    }).catch(e=>{if(!c.signal.aborted){setPage(old=>({...old,busy:false,error:e.message}));if(e.status===401||e.status===403)onFailure?.(e);}});
    return ()=>c.abort();
  },[api,path,request,equipmentId]);
  return <div><label>{field.label}<select required aria-label={field.label} value={value?.recordId===equipmentId?value.sha256:''} onChange={e=>{
    const row=page.rows.find(v=>v.sha256===e.target.value);onChange({[field.key]:row?{recordId:row.recordId,revision:row.revision,sha256:row.sha256}:null});
  }}><option value="">Select a returned custody interval</option>{page.rows.map(r=><option key={r.sha256} value={r.sha256}>{r.start} – {r.end} · Edition {r.revision}</option>)}</select></label>
    {page.error&&<p role="alert">{page.error} <button type="button" onClick={()=>setRequest(v=>({...v,attempt:v.attempt+1}))}>Retry</button></p>}
    {page.next!==null&&<button type="button" disabled={page.busy} onClick={()=>setRequest({before:page.next,attempt:0})}>Load more custody intervals</button>}</div>;
}
export default function EquipmentReturnChoice({form,branch,...props}){
  const id=form.equipment?.recordId;
  return id?<ClosedIntervals key={id} equipmentId={id} path={'/v1/branches/'+branch+'/equipment/'+id+'/returns'} {...props}/>:
    <p>Select equipment to see its returned custody intervals.</p>;
}
