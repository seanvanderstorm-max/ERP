import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import ClaimCollectionObservations from '../../../../src/ClaimCollectionObservations.jsx';

const uid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const base={subject:uid(1),tenantId:uid(2),entityId:uid(3),branchIds:[uid(4)],grants:['jobs:read','claims:read','claims:write','claim-collections:read','claim-collections:write']};
const job={id:uid(5),branchId:uid(4),revision:1,state:'draft'};
const claim={id:uid(6),jobId:job.id,branchId:job.branchId,revision:1};
const fixture=window.fixture={records:[],keys:[],calls:0,failAfterSave:false,failNextSession:false,failAfterCommit:false,badPage:false,holdSave:false,releaseSave:null};
const scope=()=>window.currentScope;
const api={
 async session(){fixture.calls++;if(fixture.failAfterSave||fixture.failNextSession){fixture.failAfterSave=false;fixture.failNextSession=false;throw Object.assign(Error('Session changed'),{status:403});}return scope();},
 async claim(id){return window.currentClaim.id===id?window.currentClaim:null;},
 async collectionObservationsPage(id){const records=fixture.records.filter(r=>r.claimId===id);return fixture.badPage?{items:records}:{items:records,nextCursor:null};},
 async collectionObservation(id){return fixture.records.find(x=>x.id===id)??null;},
 async collectionObservationVersionsPage(id){const r=fixture.records.find(x=>x.id===id);return {versions:r?[{number:1,action:'create',snapshot:r}]:[],nextVersion:null};},
 async beginCollectionObservationSave(){const context=await this.session();return {context,send:async(payload,key)=>{
  fixture.keys.push(key);
  const selected=window.currentClaim;let result=fixture.records.find(x=>x.claimId===selected.id);
  if(!result){result={id:uid(7),tenantId:base.tenantId,entityId:base.entityId,claimId:selected.id,jobId:selected.jobId,branchId:selected.branchId,revision:1,source:{claimVersionId:uid(8),claimRevision:1,claimSnapshot:{id:selected.id,jobId:selected.jobId,branchId:selected.branchId,revision:1},jobId:selected.jobId,branchId:selected.branchId},data:payload.data,sourceStale:false};fixture.records.push(result);}
  if(fixture.holdSave)await new Promise(resolve=>{fixture.releaseSave=resolve;});
  if(fixture.failAfterCommit){fixture.failAfterCommit=false;throw Object.assign(Error('Simulated connection failure'),{status:503});}
  if(fixture.keys.length===1&&!fixture.holdSave)fixture.failAfterSave=true;
  return {record:result,sourceStale:false};
 }};}
};
function App(){
 const [ctx,setCtx]=useState(base),[changed,setChanged]=useState(false);window.currentScope=ctx;
 const currentJob=changed?{...job,id:uid(11)}:job,currentClaim=changed?{...claim,id:uid(10),jobId:currentJob.id}:claim;window.currentClaim=currentClaim;
 return <><button onClick={()=>setCtx({...base,subject:uid(9)})}>Switch user</button><button onClick={()=>setChanged(true)}>Switch job and claim</button><button onClick={()=>setCtx({...base,grants:base.grants.filter(g=>g!=='claim-collections:write')})}>Use read only</button><button onClick={()=>setCtx({...base,grants:base.grants.filter(g=>!g.startsWith('claim-collections:'))})}>Revoke collection access</button><ClaimCollectionObservations api={api} ctx={ctx} claim={currentClaim} job={currentJob} onFailure={()=>{}}/></>;
}
createRoot(document.getElementById('root')).render(<App/>);
