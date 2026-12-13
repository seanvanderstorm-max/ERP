import React,{useEffect,useState} from 'react';

export default function AllowanceBalance({api,base,job,section,sourceId,sourceSha256,onFailure}){
  const [report,setReport]=useState(null),[error,setError]=useState('');
  const path=base+'/'+section.id+'/allowance-balance/'+sourceId;
  useEffect(()=>{
    const ctrl=new AbortController();setReport(null);setError('');
    async function load(){
      const r=await api.request(path,{signal:ctrl.signal});
      if(r.jobId!==job.id||r.sectionId!==section.id||r.sourceId!==sourceId||r.sourceSha256!==sourceSha256||r.revision!==section.revision||r.latestSha256!==section.latestSha256||
        ![r.authorized,r.used,r.remaining].every(n=>Number.isSafeInteger(n)&&n>=0)||r.authorized-r.used!==r.remaining)throw Error('Refresh the section for the current allowance balance.');
      if(!ctrl.signal.aborted)setReport(r);
    }
    load().catch(e=>{if(!ctrl.signal.aborted){setError(e.message);if(e.status===401||e.status===403)onFailure(e);}});
    return ()=>ctrl.abort();
  },[api,path,job.id,section.id,section.latestSha256,section.revision,sourceId,sourceSha256,onFailure]);
  if(error)return <p role="alert">{error}</p>;
  return <p role="status">{report?`${report.code} · ${report.remaining} of ${report.authorized} units remaining (${report.unit}).`:'Loading allowance balance…'}</p>;
}
