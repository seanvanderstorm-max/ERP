import {useEffect,useRef,useState} from 'react';
import {sameReviewScope} from './lib/claim-contract-review.mjs';

export function useClaimScopeReview({api,ctx,claimId,suffix='',validReport,validHistory,onFailure,onCommitted,externalRevision}){
  const commandPath='/v1/claims/'+encodeURIComponent(claimId)+'/scope-matches',path=commandPath+suffix;
  const [report,setReport]=useState(null),[history,setHistory]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [uncertain,setUncertain]=useState(false),active=useRef(null),pending=useRef(null),lastExternal=useRef(externalRevision);
  useEffect(()=>()=>{active.current?.abort();},[api,path]);
  async function run(work){
    if(active.current)return;
    const ctrl=new AbortController();active.current=ctrl;setBusy(true);setError('');
    try{await work(ctrl.signal);}catch(err){
      if(!ctrl.signal.aborted){setError(err.message||'Unable to review the scope match.');if(err.status===401||err.status===403)onFailure?.(err);}
    }finally{if(active.current===ctrl){active.current=null;if(!ctrl.signal.aborted)setBusy(false);}}
  }
  async function load(signal,showHistory=Boolean(history)){
    const data=await api.request(path,{signal});
    if(!validReport(data))throw Error('The scope review sources could not be verified.');
    const prior=showHistory?await api.request(path+'/history',{signal}):null;
    if(prior&&!validHistory(prior))throw Error('The scope review history could not be verified.');
    if(!signal.aborted){setReport(data);setHistory(prior);}
  }
  useEffect(()=>{
    if(lastExternal.current===externalRevision||busy||uncertain)return;
    lastExternal.current=externalRevision;
    if(report)run(load);
  },[externalRevision,busy,uncertain,report]);
  function browse(){
    run(async signal=>{
      const before=history?.nextBeforeRevision;
      const data=await api.request(path+'/history'+(before?'?beforeRevision='+before:''),{signal});
      if(!validHistory(data,before))throw Error('The scope review history could not be verified.');
      if(!signal.aborted)setHistory({items:[...(history?.items??[]),...data.items],nextBeforeRevision:data.nextBeforeRevision});
    });
  }
  function save(makeFacts,after){
    run(async signal=>{
      if(!pending.current){
        const facts=makeFacts(),basis=facts.basis.trim();
        if(!basis||basis.length>500||/\p{Cc}/u.test(basis))throw Error('Enter a single-line review basis of up to 500 characters.');
        pending.current={id:crypto.randomUUID(),after,action:facts.action,revision:report.revision,
          body:JSON.stringify({...facts,basis,expectedRevision:report.revision,expectedSha256:report.sha256})};
      }
      const command=pending.current;let sent=false;
      try{
        const auth=await api.request('/auth/session',{signal});
        if(!sameReviewScope(ctx,auth?.context)||!auth.csrfToken)throw Error('Your workspace changed. Reopen this claim.');
        sent=true;
        const result=await api.request(commandPath,{method:'POST',signal,body:command.body,headers:{'content-type':'application/json',
          'x-csrf-token':auth.csrfToken,'idempotency-key':command.id}});
        if(!result?.event?.sha256||result.event.action!==command.action||result.event.revision!==command.revision+1)
          throw Error('The result could not be verified. Retry the exact review.');
      }catch(err){
        if(signal.aborted)return;
        if(sent&&(!err.status||err.status>=500))setUncertain(true);
        else if(err.status===409){pending.current=null;setUncertain(false);await load(signal);throw Error('The sources or review changed. Check the refreshed lines and submit again.');}
        else if(!uncertain)pending.current=null;
        throw err;
      }
      if(signal.aborted)return;
      pending.current=null;setUncertain(false);command.after?.();onCommitted?.();
      await load(signal,command.action==='withdraw'||Boolean(history));
    });
  }
  return {report,history,busy,error,uncertain,refresh:()=>run(load),browse,save,retry:()=>{if(pending.current)save();}};
}
