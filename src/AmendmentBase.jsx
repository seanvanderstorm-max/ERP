import {localCalendarDay} from './lib/workspace-overview.mjs';
import React,{useEffect,useRef,useState} from 'react';
import {signedDollars} from './lib/progress-retainage.mjs';
import {handoffByteHash} from './lib/claim-handoff.mjs';

const external=()=>({kind:'external_reference',reference:'',sha256:''});
export const blankAmendmentBase=()=>({contractReference:'',convertedJobReference:'',signer:'',signedDate:'',amount:'',evidence:external()});
export function SignedEvidenceSource({link,jobId,api,ctx,hashLabel='Evidence SHA-256',downloadLabel='Download signed document version'}){
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  async function download(){
    setBusy(true);setError('');
    try{
      const blob=await api.download(jobId,link.documentId,link.versionId),hash=await handoffByteHash(await blob.arrayBuffer());
      if(hash!==link.sha256)throw Error('The file checksum differs from the recorded evidence.');
      if(alive.current){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=link.filename??'signed-document';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
    }catch(e){if(alive.current)setError(e.message);}
    finally{if(alive.current)setBusy(false);}
  }
  return <><p>{link.kind==='job_document'?'Job document '+link.documentId+' · Document version '+link.versionId:'External evidence '+link.reference}</p>
    <p>{hashLabel} <code>{link.sha256}</code></p>
    {link.kind==='job_document'&&ctx.grants.includes('documents:read')&&<button type="button" disabled={busy} className="text-button" onClick={download}>{downloadLabel}</button>}
    {error&&<p role="alert">{error}</p>}</>;
}
export function AmendmentBaseFacts({base,api,ctx}){
  return <section aria-label="Observed external signature evidence"><h5>Observed external signature evidence</h5>
    <p>Contract {base.contractReference} · Converted job {base.convertedJobReference}</p>
    <p>Customer {base.customerName} · Signed by {base.signer} · {base.signedDate} · Original amount {signedDollars(base.originalAmountCents)}</p>
    <SignedEvidenceSource link={base.evidence} jobId={base.jobId} {...{api,ctx}}/>
    <p>Base revision {base.revision} · {base.status} · Recorded by {base.recordedBy}</p>
    {base.status!=='recorded'&&<p>Reviewed by {base.actor} · {base.reviewNote}</p>}
    <p>Signed base SHA-256 <code>{base.sha256}</code></p>
  </section>;
}
export function AmendmentBaseFields({api,ctx,job,draft,setDraft,locked}){
  const set=(key,v)=>setDraft(d=>({...d,[key]:v}));
  return <fieldset disabled={locked}><legend>Observed externally signed contract for {job.customerName}</legend>
    {[['contractReference','Contract reference'],['convertedJobReference','Converted job reference'],['signer','Customer signer']].map(([k,label])=>
      <label key={k}>{label}<input maxLength={200} required value={draft[k]} onChange={e=>set(k,e.target.value)}/></label>)}
    <label>Contract signing date<input type="date" required max={localCalendarDay()} value={draft.signedDate} onChange={e=>set('signedDate',e.target.value)}/></label>
    <label>Original contract amount<input inputMode="decimal" required value={draft.amount} onChange={e=>set('amount',e.target.value)}/></label>
    <SignatureEvidenceFields {...{api,ctx,job,draft,setDraft}} label="Signed evidence source"/>
  </fieldset>;
}
export function SignatureEvidenceFields({api,ctx,job,draft,setDraft,label,requireExternalHash=true,documentLabel='Signed job document',versionLabel='Signed document version'}){
  const [docs,setDocs]=useState([]),[versions,setVersions]=useState([]),[docId,setDocId]=useState(''),[error,setError]=useState('');
  const [cursor,setCursor]=useState(''),[next,setNext]=useState(null),[listing,setListing]=useState(false);
  const source=draft.evidence.kind,grant=ctx.grants.includes('documents:read');
  useEffect(()=>{
    let live=true;
    if(source==='job_document'&&grant){
      setError('');setListing(true);
      (async()=>{
        const params=new URLSearchParams({limit:'10'});if(cursor)params.set('afterId',cursor);
        const page=await api.request('/v1/jobs/'+encodeURIComponent(job.id)+'/documents?'+params);
        if(!Array.isArray(page.records)||page.records.length>10||page.nextCursor&&page.nextCursor===cursor)throw Error('The job document list could not be verified.');
        const named=await Promise.all(page.records.map(async d=>{
          const versions=await api.versions(job.id,d.id);
          return {...d,filename:versions.find(v=>v.number===d.revision)?.filename??d.id,versions:versions.filter(v=>v.scanState==='clean')};
        }));
        if(live){setDocs(d=>cursor?[...d,...named]:named);setNext(page.nextCursor);}
      })().catch(e=>{if(live)setError(e.message);}).finally(()=>{if(live)setListing(false);});
    }
    return ()=>{live=false;};
  },[api,job.id,source,grant,cursor]);
  const set=(key,v)=>setDraft(d=>({...d,[key]:v})),mode=k=>{
    setDocId('');setDocs([]);setVersions([]);setCursor('');setNext(null);set('evidence',k==='external_reference'?external():{kind:'job_document'});};
  return <><label>{label}<select aria-label={label} value={source} onChange={e=>mode(e.target.value)}>
      <option value="external_reference">External reference</option>{grant&&<option value="job_document">Job document</option>}</select></label>
    {source==='external_reference'?<>
      <label>External evidence reference<input maxLength={200} required value={draft.evidence.reference} onChange={e=>set('evidence',{...draft.evidence,reference:e.target.value})}/></label>
      <label>Evidence SHA-256<input required={requireExternalHash} minLength={64} maxLength={64} value={draft.evidence.sha256} onChange={e=>set('evidence',{...draft.evidence,sha256:e.target.value})}/></label></>:<>
      <label>{documentLabel}<select aria-label={documentLabel} required value={docId} onChange={e=>{setDocId(e.target.value);
        setVersions(docs.find(d=>d.id===e.target.value)?.versions??[]);set('evidence',{kind:'job_document'});}}>
        <option value="">Select a document</option>{docs.map(d=><option key={d.id} value={d.id}>{d.title??d.filename??d.id}</option>)}</select></label>
      <label>{versionLabel}<select aria-label={versionLabel} required value={draft.evidence.versionId??''} onChange={e=>{const v=versions.find(v=>v.id===e.target.value);
        set('evidence',v?{kind:'job_document',documentId:docId,versionId:v.id,sha256:v.sha256}:{kind:'job_document'});}}>
        <option value="">Select a verified file version</option>{versions.map(v=><option key={v.id} value={v.id}>{v.filename} · version {v.number}</option>)}</select></label>
      {listing&&<p role="status">Loading job documents…</p>}
      {next&&<button type="button" className="text-button" disabled={listing} onClick={()=>setCursor(next)}>Load more job documents</button>}
      {error&&<p role="alert">{error}</p>}
    </>}
  </>;
}
