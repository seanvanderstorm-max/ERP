import {useEffect,useRef,useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';

export function useAmendmentAction({api,ctx,path,onFailure}){
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[uncertain,setUncertain]=useState(false);
  const active=useRef(null),pending=useRef(null);
  useEffect(()=>()=>{active.current?.abort();},[api,path]);
  async function run(work){
    if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');
    try{await work(ctrl.signal);}catch(e){if(!ctrl.signal.aborted){setError(e.message);if(e.status===401||e.status===403)onFailure?.(e);}}
    finally{if(active.current===ctrl){active.current=null;if(!ctrl.signal.aborted)setBusy(false);}}
  }
  function commit(makeBody,accept,after,onConflict){
    run(async signal=>{
      if(!pending.current)pending.current={key:crypto.randomUUID(),body:JSON.stringify(makeBody())};
      const cmd=pending.current;let sent=false,response;
      try{
        const session=await api.request('/auth/session',{signal});
        if(!sameReviewScope(ctx,session?.context)||!session.csrfToken)throw Error('Reopen this amendment in the current workspace.');
        sent=true;response=await api.request(path,{method:'POST',signal,body:cmd.body,headers:{'content-type':'application/json',
          'x-csrf-token':session.csrfToken,'idempotency-key':cmd.key}});
        if(!accept(response,JSON.parse(cmd.body)))throw Error('Retry the same entry to confirm its saved version.');
      }catch(e){
        if(signal.aborted)return;
        if(e.status===409){pending.current=null;setUncertain(false);if(onConflict)await onConflict(signal);throw e;}
        if(sent&&(!e.status||e.status>=500))setUncertain(true);else if(!uncertain)pending.current=null;
        throw e;
      }
      if(signal.aborted)return;
      pending.current=null;setUncertain(false);await after(response,signal);
    });
  }
  return {busy,error,uncertain,locked:busy||uncertain,run,commit};
}
