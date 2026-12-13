import React,{useEffect,useRef,useState} from 'react';
import {readSectionSource} from './lib/section-source.mjs';

function SourceDetail({api,ctx,viewJobId,branchId,propertyId,customerId,sectionId,sourceEventId,sourceJobId,sourceJobNumber,sourceSha256,onBack,backLabel,onFailure}){
  const [data,setData]=useState(null),[error,setError]=useState('');
  const failure=useRef(onFailure);failure.current=onFailure;
  useEffect(()=>{
    const ctrl=new AbortController();
    const target={viewJobId,branchId,propertyId,customerId,sectionId,sourceEventId,sourceJobId,sourceSha256};
    readSectionSource(api,ctx,target,ctrl.signal).then(result=>{
      if(!ctrl.signal.aborted)setData(result);
    }).catch(e=>{
      if(ctrl.signal.aborted)return;
      setError(e.message);
      if(e.status===401||e.status===403)failure.current(e);
    });
    return ()=>ctrl.abort();
  },[api,ctx,viewJobId,branchId,propertyId,customerId,sectionId,sourceEventId,sourceJobId,sourceSha256]);
  return <section aria-label="Roof section source entry">
    <button type="button" className="text-button" onClick={onBack}>{backLabel}</button>
    {error?<p role="alert">{error}</p>:!data?<p role="status">Loading source entry…</p>:<>
      <h3>{data.title}</h3>
      <p>{data.section.name} · Section {data.section.number} · Revision {data.event.revision}</p>
      <dl><dt>Source job</dt><dd>{sourceJobNumber||data.event.jobId}</dd>
        <dt>Recorded</dt><dd>{new Date(data.event.createdAt).toLocaleString()}</dd>
        {data.fields.map(field=><React.Fragment key={field.key}>
          <dt>{field.label}</dt><dd style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{String(field.value)}</dd>
        </React.Fragment>)}
      </dl>
      {data.event.summary&&<p>{data.event.summary}</p>}
      <details><summary>Entry verification</summary>
        <dl><dt>Source job ID</dt><dd>{data.event.jobId}</dd>
          <dt>SHA-256 checksum</dt><dd style={{overflowWrap:'anywhere'}}><code>{data.event.sha256}</code></dd></dl>
      </details>
    </>}
  </section>;
}
export default function SectionSourceEntry(props){
  const {ctx,branchId,propertyId,customerId,viewJobId,sectionId,sourceEventId,sourceJobId,sourceJobNumber,sourceSha256}=props;
  const key=JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants,branchId,propertyId,customerId,
    viewJobId,sectionId,sourceEventId,sourceJobId,sourceJobNumber,sourceSha256]);
  return <SourceDetail key={key} {...props}/>;
}
