import React,{useState,useRef,useEffect,useCallback} from 'react';
import {uploadDigest,pendingUpload,savePendingUpload} from './lib/pending-document-upload.mjs';
import EvidenceUsage from './EvidenceUsage.jsx';
import {FileText} from 'lucide-react';
const can=(ctx,action)=>!!ctx?.grants.includes(action);
const Label=({children})=><span className="protected-label">{children}</span>;
const Notice=({children,error=false})=><div className={`protected-notice ${error?'is-error':''}`} role={error?'alert':'status'}>{children}</div>;
function verdictHelp(state,current,canUpload){
 if(state==='clean')return current?'This edition is approved for evidence.':'This earlier edition is available for historical review.';
 if(state==='rejected')return canUpload?'Rejected by scanning. Choose a replacement file for this document.':'Rejected by scanning. Ask a document uploader for a replacement.';
 return current&&canUpload?'Quarantined. Check scanning availability before retrying this edition.':'Quarantined. A document uploader can review the current edition.';
}
const message=error=>error.status===409?'This record changed or is closed. Refresh and review before trying again.':error.message;
export default function PrivateDocuments({owner,ctx,api,onFailure,editable=true,uploadAllowed=editable,title="Private documents"}){
  const [docs,setDocs]=useState([]),[versions,setVersions]=useState({}),[error,setError]=useState(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[file,setFile]=useState(null),[target,setTarget]=useState(''),[uncertain,setUncertain]=useState(false),[notice,setNotice]=useState('');
  const [scanner,scanned]=useState('checking'),[attempt,checkAgain]=useState(0);
  useEffect(()=>{const c=new AbortController();scanned('checking');api.scanning({signal:c.signal}).then(r=>{if(!c.signal.aborted)scanned(['available','unavailable','unconfigured'].includes(r.status)?r.status:'unknown');}).catch(()=>{if(!c.signal.aborted)scanned('unknown');});return ()=>c.abort();},[api,attempt]);
  const storageKey='roofus.pending-upload.'+JSON.stringify([ctx.tenantId,ctx.entityId,ctx.subject,owner.id]);
  const [recovery,recover]=useState(()=>pendingUpload(storageKey));
  const [recoveryBasis,showBasis]=useState(null);
  async function checkRecovery(){setError(null);setBusy(true);try{const r=await api.request('/v1/documents/recovery-basis');if(mounted.current)showBasis(r);}catch(e){if(mounted.current){setError(message(e));onFailure(e);}}finally{if(mounted.current)setBusy(false);}}
  const [queueOnly,filterQueue]=useState(false);
  const pending=useRef(),rescanPending=useRef(),mounted=useRef(true),input=useRef();
  const load=useCallback(async()=>{setLoading(true);setError(null);try{
    const documents=await api.documents(owner.id);const entries=await Promise.all(documents.map(async d=>[d.id,await api.versions(owner.id,d.id)]));
    if(mounted.current){setDocs(documents);setVersions(Object.fromEntries(entries));}
  }catch(e){if(mounted.current){setDocs([]);setVersions({});setError(message(e));onFailure(e);}}finally{if(mounted.current)setLoading(false);}},[api,owner.id,onFailure]);
  useEffect(()=>{mounted.current=true;void load();return()=>{mounted.current=false;};},[load]);
  async function upload(event){event.preventDefault();if(!file&&!pending.current)return;setBusy(true);setError(null);
    try{
      if(!pending.current){
        const sha256=await uploadDigest(file),saved=recovery??pendingUpload(storageKey);
        if(saved&&(saved.sha256!==sha256||saved.size!==file.size||saved.name!==file.name)){setError('Choose the original file. Its name, size and content must match the interrupted upload.');return;}
        const document=saved?saved.document:docs.find(d=>d.id===target)??null;
        const entry=saved??{name:file.name,size:file.size,sha256,key:crypto.randomUUID(),document:document?{id:document.id,revision:document.revision}:null};
        savePendingUpload(storageKey,entry);recover(entry);pending.current={...entry,file};
      }
      const p=pending.current,result=await api.upload(owner.id,p.file,p.key,p.document);
      if(result?.version?.sha256!==p.sha256||result.version.byteLength!==p.size||result.version.filename!==p.name||!result.document?.id||result.version.documentId!==result.document.id||p.document&&result.document.id!==p.document.id)throw Error('The saved file identity could not be verified. Retry the original upload.');
      if(!mounted.current)return;savePendingUpload(storageKey,null);recover(null);pending.current=null;setFile(null);setTarget('');if(input.current)input.current.value='';setUncertain(false);setNotice(result.version.scanState==='clean'?'Document saved and approved for download.':'Document saved. It is not approved for download.');await load();}
    catch(e){if(mounted.current){setError(message(e));const definitive=e.status>=400&&e.status<500;setUncertain(!definitive);if(definitive){pending.current=null;savePendingUpload(storageKey,null);recover(null);}onFailure(e);}}
    finally{if(mounted.current)setBusy(false);}
  }
  async function rescan(document,version){
    if(busy||(uncertain&&!rescanPending.current))return;
    rescanPending.current??={document,version,key:crypto.randomUUID()};setBusy(true);setError(null);setNotice('');
    try{
      const p=rescanPending.current,result=await api.rescan(owner.id,p.document,p.version,p.key);
      if(!mounted.current)return;
      if(result?.document?.id!==p.document.id||result.document.revision!==p.document.revision+1||result.sourceVersionId!==p.version.id||result.version?.documentId!==p.document.id||!result.version.id||result.version.id===p.version.id||result.version.number!==p.version.number+1||result.version.filename!==p.version.filename||result.version.mediaType!==p.version.mediaType||result.version.sha256!==p.version.sha256||result.version.byteLength!==p.version.byteLength||!['clean','rejected'].includes(result.version.scanState))throw Error('The rescan result could not be verified. Retry the same action.');
      rescanPending.current=null;setUncertain(false);setNotice('Rescan saved as version '+result.version.number+' · '+result.version.scanState+'. The original version remains in the history.');await load();
    }catch(e){if(mounted.current){const definitive=e.code==='DOCUMENT_SCANNER_UNAVAILABLE'||(e.status&&e.status<500);setError(e.code==='DOCUMENT_SCANNER_UNAVAILABLE'?'The document scanner is not ready. It may be unavailable or may not have passed its required checks. No rescan version was created.':message(e));setUncertain(!definitive);if(definitive)rescanPending.current=null;onFailure(e);}}
    finally{if(mounted.current)setBusy(false);}
  }
  async function download(document,version){setError(null);setBusy(true);try{
    const blob=await api.download(owner.id,document.id,version.id);if(!mounted.current)return;
    const url=URL.createObjectURL(blob),anchor=window.document.createElement('a');anchor.href=url;anchor.download=version.filename;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){if(mounted.current){setError(message(e));onFailure(e);}}finally{if(mounted.current)setBusy(false);}}
  async function retire(document){setError(null);setBusy(true);try{await api.retire(owner.id,document);if(mounted.current){setNotice('Document retired. Its history remains retained.');await load();}}catch(e){if(mounted.current){setError(message(e));onFailure(e);}}finally{if(mounted.current)setBusy(false);}}
  const queued=docs.filter(d=>versions[d.id]?.find(v=>v.number===d.revision)?.scanState==='quarantined');
  async function resumeScans(){
    if(busy||uncertain||scanner!=='available')return;
    const batch=queued.slice(0,3);setBusy(true);setError(null);let completed=0;
    try{for(const doc of batch){const v=versions[doc.id].find(x=>x.number===doc.revision);
      const result=await api.rescan(owner.id,doc,v,'queue-rescan-'+v.id);
      if(result.sourceVersionId!==v.id||result.version.sha256!==v.sha256||result.version.number!==v.number+1||!['clean','rejected'].includes(result.version.scanState))throw Error('Review this document history before resuming scanning.');
      completed++;
    }}catch(e){if(mounted.current){setError(message(e));onFailure(e);}}
    finally{if(mounted.current){setNotice(completed+' of '+batch.length+' queued scans completed. Earlier versions remain in history.');setBusy(false);await load();}}
  }
  const visible=queueOnly?queued:docs;
  return <section className="card padded protected-documents"><div className="section-head"><div><h2>{title}</h2><p>Version history and controlled downloads</p></div><button className="button secondary" onClick={load} disabled={busy||loading||uncertain}>Refresh documents</button></div>
    <p aria-label="Document scanning availability">Document scanning · {{checking:'Checking availability…',available:'Available for file checks',unavailable:'Scanner unreachable or qualification incomplete',unconfigured:'Scanner has not been configured',unknown:'Availability could not be checked'}[scanner]} <button type="button" className="text-button" disabled={scanner==='checking'} onClick={()=>checkAgain(v=>v+1)}>Check scanner</button></p>
    {error&&<Notice error>{error}</Notice>}{uncertain&&<Notice>The last result is uncertain. Retry the same action to confirm it. If you leave this page, inspect the document history before trying again. {rescanPending.current&&<button type="button" className="button secondary" disabled={busy} onClick={()=>rescan()}>Retry same rescan</button>}</Notice>}{notice&&<Notice>{notice}</Notice>}
    {recovery&&<p role="status">Recover interrupted upload · {recovery.name} ({recovery.size} bytes). Select the original file to resume the same request.</p>}
    {can(ctx,'documents:upload')&&uploadAllowed&&<form onSubmit={upload} className="protected-upload"><fieldset disabled={busy||uncertain&&!!pending.current}><label><Label>Document version</Label><select aria-label="Document version" disabled={!!recovery} value={recovery?recovery.document?.id??'':target} onChange={e=>setTarget(e.target.value)}><option value="">New document</option>{docs.map(d=><option key={d.id} value={d.id}>{versions[d.id]?.find(v=>v.number===d.revision)?.filename??'Existing document'} · revision {d.revision}</option>)}</select></label><label><Label>Choose document</Label><input ref={input} type="file" accept="application/pdf,image/png,image/jpeg,text/csv,.csv" onChange={e=>{const next=e.target.files?.[0],limit=next&&/\.csv$/i.test(next.name)?1024*1024:5*1024*1024;setError(null);if(next&&(next.size<1||next.size>limit)){setFile(null);e.target.value='';setError('Choose a PDF, PNG or JPEG up to 5 MiB, or a UTF-8 CSV up to 1 MiB.');}else setFile(next??null);}}/></label></fieldset><button className="button primary" disabled={busy||!!rescanPending.current||(!file&&!pending.current)}>{busy?'Working…':uncertain?'Retry upload':'Upload document'}</button><small>PDF, PNG or JPEG up to 5 MiB · UTF-8 CSV up to 1 MiB. Unapproved files stay quarantined. Rescanning the current quarantined version requires a configured scanner and saves a new version.</small></form>}
    {api.request&&['records:export','documents:export','cost:read'].every(g=>can(ctx,g))&&<details><summary>Company document recovery check</summary><button type="button" disabled={busy} onClick={checkRecovery}>Verify recovery basis</button>{recoveryBasis&&<p>{recoveryBasis.documents.versions} document editions · {recoveryBasis.references} retained review references · {recoveryBasis.verdicts.map(v=>v.editions+' '+v.verdict).join(', ')} · Verification {recoveryBasis.basisSha256}</p>}</details>}
    <label><input type="checkbox" checked={queueOnly} onChange={e=>filterQueue(e.target.checked)}/> Show only uploads awaiting scanning ({queued.length})</label>
    {queueOnly&&queued.length>0&&uploadAllowed&&can(ctx,'documents:upload')&&<button type="button" className="button secondary" disabled={busy||uncertain||scanner!=='available'} onClick={resumeScans}>Resume up to three queued scans</button>}
    {queueOnly&&!loading&&<p role="status">{queued.length?'Showing current pending editions for this record.':'No uploads are awaiting scanning on this record.'}</p>}
    {loading?<Notice>Loading document history…</Notice>:docs.length===0?<div className="protected-empty"><FileText/><h3>No documents yet</h3><p>Uploaded files and their immutable versions will appear here.</p></div>:visible.map(d=><article className="protected-document" key={d.id}><div className="section-head"><strong>{versions[d.id]?.find(v=>v.number===d.revision)?.filename??'Document'}</strong>{editable&&can(ctx,'documents:delete')&&<button className="button secondary" disabled={busy||uncertain} onClick={()=>retire(d)}>Retire document</button>}</div>{(versions[d.id]??[]).filter(v=>!queueOnly||v.number===d.revision).sort((a,b)=>b.number-a.number).map(v=><div className="protected-version" key={v.id}><span><strong>Version {v.number} · {v.filename}</strong>{v.scanState==='clean'&&v.number<d.revision&&<small>Superseded clean evidence · Reviewed edition {v.number} · Current edition {d.revision}</small>}<small>{v.byteLength.toLocaleString()} bytes · {new Date(v.createdAt).toLocaleString()}</small></span><span className={`badge ${v.scanState==='clean'?'green':'orange'}`}>{v.scanState}</span><small>{verdictHelp(v.scanState,v.number===d.revision,uploadAllowed&&can(ctx,'documents:upload'))}</small>{api.request&&d.jobId&&<EvidenceUsage {...{api,onFailure}} jobId={d.jobId} doc={d.id} version={v.id}/>}{v.scanState==='rejected'&&v.number===d.revision&&uploadAllowed&&can(ctx,'documents:upload')&&<button type="button" className="text-button" disabled={busy||uncertain} onClick={()=>{setTarget(d.id);input.current?.focus();}}>Choose a replacement file</button>}<button className="button secondary" disabled={busy||uncertain||v.scanState!=='clean'} onClick={()=>download(d,v)}>Download</button>{uploadAllowed&&can(ctx,'documents:read')&&can(ctx,'documents:upload')&&v.number===d.revision&&v.scanState==='quarantined'&&<button className="button secondary" disabled={busy||uncertain} onClick={()=>rescan(d,v)}>Rescan quarantined version</button>}</div>)}</article>)}
  </section>;
}



