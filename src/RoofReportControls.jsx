import React,{useEffect,useRef,useState} from 'react';
import {confirmDispatchScope} from './lib/service-dispatch.mjs';

export function useRoofReport(api,ctx,path,verify,onFailure){
  const [result,setResult]=useState(null),[attempt,setAttempt]=useState(0);
  const failure=useRef(onFailure);failure.current=onFailure;
  useEffect(()=>{
    if(!path){setResult(null);return;}
    const ctrl=new AbortController();
    async function read(){
      await confirmDispatchScope(api,ctx,ctrl.signal);
      const page=await api.request(path,{signal:ctrl.signal});
      await verify(page);
      await confirmDispatchScope(api,ctx,ctrl.signal);
      if(!ctrl.signal.aborted)setResult({path,ctx,page,attempt});
    }
    read().catch(e=>{if(!ctrl.signal.aborted){
      setResult({path,ctx,error:e.message,attempt});if(e.status===401||e.status===403)failure.current(e);
    }});
    return()=>ctrl.abort();
  },[api,ctx,path,verify,attempt]);
  const current=result?.path===path&&result?.ctx===ctx&&result?.attempt===attempt?result:null;
  return {page:current?.page,error:current?.error,refresh:()=>setAttempt(x=>x+1)};
}

export function ReportSize({label,value,onChange}){
  return <label>{label}<select aria-label={label} value={value} onChange={e=>onChange(Number(e.target.value))}>
    {[10,25,50,100].map(n=><option key={n} value={n}>{n}</option>)}</select></label>;
}
export function ReportPages({name,cursors,setCursors,next}){
  return <nav aria-label={name+' pages'} className="protected-actions">
    <button type="button" className="button secondary" disabled={cursors.length<2}
      onClick={()=>setCursors(cursors.slice(0,-1))}>Previous {name} page</button>
    <button type="button" className="button secondary" disabled={!next}
      onClick={()=>setCursors([...cursors,next])}>Next {name} page</button>
  </nav>;
}
