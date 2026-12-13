import React,{useEffect,useRef,useState} from 'react';
import ContractsWorkspace from './ContractsWorkspace.jsx';
import SupplementsWorkspace from './SupplementsWorkspace.jsx';
import CustomerAmendments from './CustomerAmendments.jsx';
import WipSignedChanges from './WipSignedChanges.jsx';
import WipPendingChanges from './WipPendingChanges.jsx';

const contractGrants=['contracts:read','jobs:read','deliveries:read','proposals:read','estimates:read','inspections:read','customers:read','properties:read'];
const claimGrants=['jobs:read','claims:read','supplements:read'];
const jobChangeGrants=['jobs:read','contracts:read','finance:read'];
const sections=[
  {id:'records',label:'Contract records',grants:contractGrants},
  {id:'supplements',label:'Supplements',grants:claimGrants},
  {id:'changes',label:'Change Orders',grants:[...claimGrants,'contracts:read']}
];

function ClaimWork({api,ctx,job,section,onFailure,onSection,target,onReturnClaim}){
  const [request,setRequest]=useState(0);
  const [claims,setClaims]=useState(null);
  const [error,setError]=useState('');
  const [claimId,setClaimId]=useState(target?.claimId??'');
  const [supplementId,setSupplementId]=useState(target?.supplementId??null);
  const [evidenceId,setEvidenceId]=useState(target?.evidenceId??null);
  const [amendment,setAmendment]=useState(target?.amendment??null);
  useEffect(()=>{
    let active=true;
    setClaims(null);setError('');
    async function load(){
      try{
        const records=await api.claims(job.id);
        if(!Array.isArray(records)||records.some(r=>!r?.id||r.jobId!==job.id||r.branchId!==job.branchId||!r.data||!Number.isSafeInteger(r.revision)))throw Error('The claims for this job could not be verified.');
        if(active){
          setClaims(records);
          setClaimId(current=>current||records[0]?.id||'');
        }
      }catch(e){if(active){setError(e.message);onFailure(e);}}
    }
    void load();
    return ()=>{active=false;};
  },[api,job.id,job.branchId,onFailure,request]);
  if(error)return <div role="alert">{error} <button type="button" className="button secondary" onClick={()=>setRequest(n=>n+1)}>Retry claims</button></div>;
  if(!claims)return <p role="status">Loading claims…</p>;
  if(!claims.length)return <p>No insurance claims have been recorded for this job.</p>;
  const claim=claims.find(r=>r.id===claimId);
  return <>
    <label>Insurance claim<select aria-label="Contract claim" value={claim?.id??''} onChange={e=>{setClaimId(e.target.value);setSupplementId(null);setEvidenceId(null);setAmendment(null);}}>
      {!claim&&<option value="">Choose an available claim</option>}
      {claims.map(r=><option key={r.id} value={r.id}>{r.data.carrier} · {r.data.claimReference}</option>)}
    </select></label>
    {!claim&&<p role="alert">The selected claim is unavailable for this job. Choose another claim to continue.</p>}
    {claim&&<div key={claim.id+':'+claim.revision}>
      {onReturnClaim&&<button type="button" className="text-button" onClick={()=>onReturnClaim({jobId:job.id,branchId:job.branchId,claimId:claim.id})}>Open insurance claim</button>}
      {section==='supplements'
        ?<SupplementsWorkspace {...{api,ctx,job,claim,onFailure}} initialSupplementId={supplementId} initialEvidenceId={evidenceId}/>
        :<CustomerAmendments {...{api,ctx,job,claim,onFailure}} openOnMount initialAmendment={amendment} onSupplement={id=>{setSupplementId(id);setEvidenceId(null);onSection('supplements');}}/>}
    </div>}
  </>;
}

export default function ContractSections({api,ctx,data,onFailure,onOpenJob,initialTarget,onReturnClaim}){
  const has=grants=>grants.every(g=>ctx.grants.includes(g));
  const jobChanges=has(jobChangeGrants);
  const allowed=sections.filter(item=>has(item.grants)||(item.id==='changes'&&jobChanges));
  const [selected,setSelected]=useState(initialTarget?.section??allowed[0]?.id);
  const [jobId,setJobId]=useState(initialTarget?.jobId??'');
  const [target,setTarget]=useState(initialTarget);
  const [linkedJob,setLinkedJob]=useState(null);
  const [jobError,setJobError]=useState('');
  const buttons=useRef({});
  const active=allowed.find(s=>s.id===selected)??allowed[0];
  const loadedJobs=data.jobs??[];
  const localTarget=loadedJobs.find(j=>j.id===target?.jobId);
  useEffect(()=>{
    if(!target||localTarget||!ctx.branchIds.some(id=>id.toLowerCase()===target.branchId.toLowerCase()))return;
    const ctrl=new AbortController();
    api.get('jobs',target.jobId).then(record=>{
      if(record?.id!==target.jobId||record.branchId!==target.branchId)throw Error('The linked job is unavailable.');
      if(!ctrl.signal.aborted)setLinkedJob(record);
    }).catch(e=>{if(!ctrl.signal.aborted){setJobError(e.message);onFailure(e);}});
    return ()=>ctrl.abort();
  },[api,target,localTarget,ctx.branchIds,onFailure]);
  if(!active)return <p role="status">This account needs contract or claims access to open this workspace.</p>;
  const jobs=linkedJob&&!loadedJobs.some(j=>j.id===linkedJob.id)?[...loadedJobs,linkedJob]:loadedJobs;
  const job=jobId?jobs.find(j=>j.id===jobId):jobs[0];
  const inaccessible=target&&(!ctx.branchIds.some(id=>id.toLowerCase()===target.branchId.toLowerCase())||localTarget&&localTarget.branchId!==target.branchId||!allowed.some(s=>s.id===target.section));
  function chooseJob(id){setJobId(id);setTarget(null);setJobError('');}
  function move(event,index){
    const offsets={ArrowRight:1,ArrowLeft:-1,Home:-index,End:allowed.length-1-index};
    if(!Object.hasOwn(offsets,event.key))return;
    event.preventDefault();
    const next=allowed[(index+offsets[event.key]+allowed.length)%allowed.length].id;
    setSelected(next);buttons.current[next]?.focus();
  }
  return <>
    <div role="tablist" aria-label="Contract sections" className="protected-actions">
      {allowed.map((item,index)=><button key={item.id} id={'contract-tab-'+item.id} type="button" role="tab"
        aria-controls="contract-section" aria-selected={item.id===active.id} tabIndex={item.id===active.id?0:-1}
        ref={node=>{buttons.current[item.id]=node;}} onKeyDown={e=>move(e,index)}
        className={'button '+(item.id===active.id?'primary':'secondary')} onClick={()=>setSelected(item.id)}>{item.label}</button>)}
    </div>
    <div role="tabpanel" id="contract-section" aria-labelledby={'contract-tab-'+active.id}>
      {active.id==='records'?<ContractsWorkspace {...{api,ctx,onFailure,onOpenJob}}/>:<>
        <div className="section-head"><h2>{active.label}</h2></div>
        {target&&(jobError||inaccessible||!job)?<div role={jobError||inaccessible?'alert':'status'}>{jobError||(inaccessible?'The linked contract work is unavailable in this account.':'Loading the linked job…')} <button type="button" className="text-button" onClick={()=>chooseJob('')}>Choose a different job</button></div>
        :job?<><label>Job<select aria-label="Contract job" value={job.id} onChange={e=>chooseJob(e.target.value)}>
          {jobs.map(j=><option key={j.id} value={j.id}>{j.number} · {j.name}{j.state==='archived'?' (archived)':''}</option>)}
        </select></label>
          {active.id==='changes'&&jobChanges&&<div className="card padded" key={'registers-'+job.id}>
            <WipSignedChanges {...{api,ctx,job,onFailure}}/>
            <WipPendingChanges {...{api,ctx,job,onFailure}}/>
          </div>}
          {has(claimGrants)&&<ClaimWork key={job.id} {...{api,ctx,job,onFailure,onReturnClaim,target}} section={active.id} onSection={setSelected}/>}
        </>:<p>No jobs are available to this account.</p>}
      </>}
    </div>
  </>;
}
