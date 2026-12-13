import React,{useEffect,useRef,useState} from 'react';

export default function VerifiedReportDownload({event,api,forms,onFailure,formats,path,prefix}){
  const format=formats[event.action],pending=useRef(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  useEffect(()=>()=>pending.current?.abort(),[api,event.sha256]);
  if(!format||!forms.some(f=>f.action===event.action))return null;
  async function download(){
    if(pending.current)return;
    const ctrl=new AbortController();pending.current=ctrl;setBusy(true);setError('');setNotice('');
    try{
      const url=path+'/'+event.workbookId+'/exports/'+event.revision+'.'+format.extension+'?sha256='+event.sha256;
      const response=await api.request(url,{rawResponse:true,signal:ctrl.signal});
      if(response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!==format.mime)throw Error('The export returned an unexpected file type.');
      const blob=await response.blob(),hash=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
      if(Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')!==event.result[format.hash])throw Error('The download differs from its saved edition.');
      if(ctrl.signal.aborted)return;
      const name=event.result.filename,match=typeof name==='string'&&/^([a-z]+)-\d{4}-(?:0[1-9]|1[0-2])-r[1-9]\d*\.(csv|json)$/.exec(name);
      if(!match||match[1]!==prefix||match[2]!==format.extension)throw Error('The filename could not be verified against the saved export.');
      const target=URL.createObjectURL(blob),link=document.createElement('a');
      link.href=target;link.download=name;
      link.click();setTimeout(()=>URL.revokeObjectURL(target),1000);setNotice('Download verified against the approved edition.');
    }catch(e){if(!ctrl.signal.aborted){setError(e.message);if([401,403].includes(e.status))onFailure(e);}}
    finally{if(!ctrl.signal.aborted){setBusy(false);pending.current=null;}}
  }
  return <div><button type="button" className="button primary" disabled={busy} onClick={download}>{format.label}</button>
    {notice&&<p role="status">{notice}</p>}{error&&<p role="alert">{error}</p>}</div>;
}
