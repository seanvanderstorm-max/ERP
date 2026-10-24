import React,{useState,useRef,useEffect,useCallback} from 'react';
import {FileText} from 'lucide-react';
const can=(ctx,action)=>!!ctx?.grants.includes(action);
const Label=({children})=><span className="protected-label">{children}</span>;
const Notice=({children,error=false})=><div className={`protected-notice ${error?'is-error':''}`} role={error?'alert':'status'}>{children}</div>;
const message=error=>error.status===409?'This record changed or is closed. Refresh and review before trying again.':error.message;
export default function PrivateDocuments({owner,ctx,api,onFailure,editable=true,uploadAllowed=editable,title="Private documents"}){
  const [docs,setDocs]=useState([]),[versions,setVersions]=useState({}),[error,setError]=useState(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[file,setFile]=useState(null),[target,setTarget]=useState(''),[uncertain,setUncertain]=useState(false),[notice,setNotice]=useState('');
  const pending=useRef(),mounted=useRef(true),input=useRef();
  const load=useCallback(async()=>{setLoading(true);setError(null);try{
    const documents=await api.documents(owner.id);const entries=await Promise.all(documents.map(async d=>[d.id,await api.versions(owner.id,d.id)]));
    if(mounted.current){setDocs(documents);setVersions(Object.fromEntries(entries));}
  }catch(e){if(mounted.current){setDocs([]);setVersions({});setError(message(e));onFailure(e);}}finally{if(mounted.current)setLoading(false);}},[api,owner.id,onFailure]);
  useEffect(()=>{mounted.current=true;void load();return()=>{mounted.current=false;};},[load]);
  async function upload(event){event.preventDefault();if(!file&&!pending.current)return;setBusy(true);setError(null);
    pending.current??={file,key:crypto.randomUUID(),document:docs.find(d=>d.id===target)};
    try{const p=pending.current,result=await api.upload(owner.id,p.file,p.key,p.document);if(!mounted.current)return;pending.current=null;setFile(null);setTarget('');if(input.current)input.current.value='';setUncertain(false);setNotice(result.version.scanState==='clean'?'Document saved and approved for download.':'Document saved. It is not approved for download.');await load();}
    catch(e){if(mounted.current){setError(message(e));setUncertain(e.status>=500);if(e.status<500)pending.current=null;onFailure(e);}}
    finally{if(mounted.current)setBusy(false);}
  }
  async function download(document,version){setError(null);setBusy(true);try{
    const blob=await api.download(owner.id,document.id,version.id);if(!mounted.current)return;
    const url=URL.createObjectURL(blob),anchor=window.document.createElement('a');anchor.href=url;anchor.download=version.filename;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){if(mounted.current){setError(message(e));onFailure(e);}}finally{if(mounted.current)setBusy(false);}}
  async function retire(document){setError(null);setBusy(true);try{await api.retire(owner.id,document);if(mounted.current){setNotice('Document retired. Its history remains retained.');await load();}}catch(e){if(mounted.current){setError(message(e));onFailure(e);}}finally{if(mounted.current)setBusy(false);}}
  return <section className="card padded protected-documents"><div className="section-head"><div><h2>{title}</h2><p>Version history and controlled downloads</p></div><button className="button secondary" onClick={load} disabled={busy||loading}>Refresh documents</button></div>
    {error&&<Notice error>{error}{uncertain&&' Retry the same upload to confirm its outcome.'}</Notice>}{notice&&<Notice>{notice}</Notice>}
    {can(ctx,'documents:upload')&&uploadAllowed&&<form onSubmit={upload} className="protected-upload"><fieldset disabled={busy||uncertain}><label><Label>Document version</Label><select aria-label="Document version" value={target} onChange={e=>setTarget(e.target.value)}><option value="">New document</option>{docs.map(d=><option key={d.id} value={d.id}>{versions[d.id]?.find(v=>v.number===d.revision)?.filename??'Existing document'} · revision {d.revision}</option>)}</select></label><label><Label>Choose document</Label><input ref={input} type="file" accept="application/pdf,image/png,image/jpeg" onChange={e=>{const next=e.target.files?.[0];setError(null);if(next&&(next.size<1||next.size>5*1024*1024)){setFile(null);e.target.value='';setError('Choose a PDF, PNG or JPEG containing 1 byte to 5 MiB.');}else setFile(next??null);}}/></label></fieldset><button className="button primary" disabled={busy||(!file&&!pending.current)}>{busy?'Working…':uncertain?'Retry upload':'Upload document'}</button><small>PDF, PNG or JPEG · Up to 5 MiB. Unapproved files stay quarantined.</small></form>}
    {loading?<Notice>Loading document history…</Notice>:docs.length===0?<div className="protected-empty"><FileText/><h3>No documents yet</h3><p>Uploaded files and their immutable versions will appear here.</p></div>:docs.map(d=><article className="protected-document" key={d.id}><div className="section-head"><strong>{versions[d.id]?.find(v=>v.number===d.revision)?.filename??'Document'}</strong>{editable&&can(ctx,'documents:delete')&&<button className="button secondary" disabled={busy} onClick={()=>retire(d)}>Retire document</button>}</div>{(versions[d.id]??[]).sort((a,b)=>b.number-a.number).map(v=><div className="protected-version" key={v.id}><span><strong>Version {v.number} · {v.filename}</strong><small>{v.byteLength.toLocaleString()} bytes · {new Date(v.createdAt).toLocaleString()}</small></span><span className={`badge ${v.scanState==='clean'?'green':'orange'}`}>{v.scanState}</span><button className="button secondary" disabled={busy||v.scanState!=='clean'} onClick={()=>download(d,v)}>Download</button></div>)}</article>)}
  </section>;
}



