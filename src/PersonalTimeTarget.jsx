import React,{useState} from 'react';
import {useSingleResult} from './useSingleResult.mjs';

export default function PersonalTimeTarget({api,onFailure,base,measure,branch,applied,onUse}){
  const path=base+'/'+measure.key+'/my-time-target';
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  function verify(row){
    if(row.branch!==branch||row.key!==measure.key||!Number.isSafeInteger(row.revision)||
       (row.minutes!==null&&!Number.isSafeInteger(row.minutes)))throw Error('The saved target could not be verified.');
    return [row];
  }
  const result=useSingleResult(api,path,verify,onFailure);
  const saved=result.items[0];
  async function save(minutes){
    setBusy(true);setNotice('');
    try{
      const [row]=verify(await api.mutate(path,{payload:{minutes,expectedRevision:saved.revision}}));
      if(row.minutes!==minutes)throw Error('The updated target could not be verified.');
      setNotice(minutes===null?'Saved target cleared.':'Target saved for this branch and measure.');
      result.retry();
    }catch(error){
      setNotice(error.message);
      if(error.status===409)result.retry();
      if(error.status===401||error.status===403)onFailure(error);
    }finally{setBusy(false);}
  }
  return <div aria-label="My saved time target">
    {result.error?<p role="alert">{result.error} <button type="button" onClick={result.retry}>Reload my target</button></p>:saved&&<>
      {saved.minutes!==null&&<p>My saved target is {saved.minutes.toLocaleString()} minutes.
        <button type="button" disabled={busy} onClick={()=>onUse(saved.minutes)}>Use my target</button>
        <button type="button" disabled={busy} onClick={()=>save(null)}>Clear saved target</button></p>}
      {applied!==null&&applied!==saved.minutes&&<button type="button" disabled={busy} onClick={()=>save(applied)}>Save reviewed target for me</button>}
    </>}
    {notice&&<p role="status">{notice}</p>}
  </div>;
}
