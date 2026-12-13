import React,{useCallback,useEffect,useRef,useState} from 'react';

const statuses={needed:'Needed',gathering:'Gathering',obtained:'Reported obtained',not_needed:'Reported not needed'};
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const validDate=x=>typeof x==='string'&&(!x||/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x);
const valid=(r,ctx,status,through)=>r&&uuid(r.id)&&uuid(r.claimId)&&uuid(r.jobId)&&uuid(r.branchId)&&uuid(r.supplementId)&&ctx.branchIds.some(b=>typeof b==='string'&&b.toLowerCase()===r.branchId.toLowerCase())&&r.job?.id===r.jobId&&r.claim?.id===r.claimId&&r.supplement?.id===r.supplementId&&typeof r.job?.name==='string'&&typeof r.job?.number==='string'&&typeof r.job?.state==='string'&&typeof r.claim?.carrier==='string'&&typeof r.claim?.claimReference==='string'&&typeof r.supplement?.title==='string'&&Number.isSafeInteger(r.supplement?.revision)&&r.supplement.revision>0&&typeof r.supplement?.sourceStale==='boolean'&&typeof r.sourceStale==='boolean'&&typeof r.data?.title==='string'&&Object.hasOwn(statuses,r.data?.status)&&validDate(r.data?.dueDate)&&(!status||r.data.status===status)&&(!through||r.data.dueDate&&r.data.dueDate<=through);

export default function EvidenceQueue({api,ctx,onBack,onOpen,onFailure}){
 const [items,setItems]=useState([]),[cursor,setCursor]=useState(null),[loading,setLoading]=useState(false),[loaded,setLoaded]=useState(false),[error,setError]=useState(''),[status,setStatus]=useState(''),[through,setThrough]=useState('');
 const [mine,showMine]=useState(false);
 const generation=useRef(0),live=useRef(true);
 useEffect(()=>()=>{live.current=false;generation.current++;},[]);
 const fetchPage=useCallback(async(next=null)=>{
  const token=++generation.current;setLoading(true);setError('');if(!next){setItems([]);setCursor(null);setLoaded(false);}
  try{
   const page=await api.evidenceQueue({cursor:next,status,through,mine});
   if(!Array.isArray(page?.items)||page.items.length>25||page.items.some(r=>!valid(r,ctx,status,through))||!(page.nextCursor===null||uuid(page.nextCursor))||page.nextCursor!==null&&(!page.items.length||page.nextCursor!==page.items.at(-1).id)||page.items.some((r,i)=>i&&r.id<=page.items[i-1].id)||next&&page.items.some(r=>r.id<=next))throw Error('The evidence follow-up list could not be verified.');
   if(live.current&&token===generation.current){setItems(old=>next?[...old,...page.items]:page.items);setCursor(page.nextCursor);setLoaded(true);}
  }catch(e){if(live.current&&token===generation.current){setItems([]);setCursor(null);setLoaded(false);setError(e.status===409?'An item changed while loading. Refresh the list to see the current results.':e.message);onFailure(e);}}
  finally{if(live.current&&token===generation.current)setLoading(false);}
 },[api,ctx,status,through,mine,onFailure]);
 useEffect(()=>{void fetchPage();return()=>{generation.current++;};},[fetchPage]);
 async function assignment(r){
   setLoading(true);setError('');try{const release=r.data.assigneeId===ctx.subject;
   await api.saveSupplementEvidence({data:{...r.data,assigneeId:release?null:ctx.subject}},'evidence-owner-'+r.id+'-'+r.revision+'-'+ctx.subject,r);await fetchPage();}
   catch(e){setError(e.message);setLoading(false);onFailure(e);}
 }
 function overdue(day){if(!day)return null;const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'}).format(new Date());return Math.max(0,(Date.parse(today)-Date.parse(day))/86400000);}
 function change(set,value){generation.current++;setItems([]);setCursor(null);setLoaded(false);setError('');set(value);}
 return <section className="card padded"><div className="section-head"><div><h2>Evidence follow-up</h2><p>Find checklist items across accessible jobs.</p></div><button className="button secondary" onClick={onBack}>Back to claims</button></div>
  <div className="protected-notice" role="status">Statuses and follow-up dates are entered by staff. They do not confirm evidence, insurer receipt, coverage or approval.</div>
  {error&&<div className="protected-notice is-error" role="alert">{error}</div>}
  <div className="protected-actions"><label><span className="protected-label">Observed evidence status</span><select aria-label="Filter evidence status" value={status} onChange={e=>change(setStatus,e.target.value)}><option value="">All statuses</option>{Object.entries(statuses).map(([id,label])=><option value={id} key={id}>{label}</option>)}</select></label>
  <label><span className="protected-label">Follow-up through (optional)</span><input aria-label="Follow-up through" type="date" value={through} onChange={e=>change(setThrough,e.target.value)}/></label><button className="button secondary" disabled={loading} onClick={()=>fetchPage()}>Refresh evidence follow-up</button></div>
  <label><input type="checkbox" checked={mine} onChange={e=>change(showMine,e.target.checked)}/> My open evidence assignments</label>
  {through&&<p>Items without a follow-up date are excluded by this date filter.</p>}{loading&&!loaded&&<p>Loading evidence items…</p>}
  {loaded&&<><p>{cursor?'More items are available. Load more to continue.':'No more results in this pass.'} This live view is ordered by record ID; refresh after changes to see items that sort before the current position.</p>{items.length?<div className="protected-records">{items.map(r=><article key={r.id}><div><strong>{r.data.title}</strong><p>Job: {r.job.number} · {r.job.name} {r.job.state==='archived'?'(archived)':''}</p><p>Claim: {r.claim.carrier} · {r.claim.claimReference}</p><p>Supplement: {r.supplement.title}</p>{['needed','gathering'].includes(r.data.status)&&<><p>{r.data.assigneeId===ctx.subject?'Assigned to you':r.data.assigneeId?'Assigned to another team member':'Unassigned'}{overdue(r.data.dueDate)>0?' · '+overdue(r.data.dueDate)+' days overdue':''}</p>{ctx.grants.includes('supplements:write')&&r.job.state!=='archived'&&(!r.data.assigneeId||r.data.assigneeId===ctx.subject)&&<button disabled={loading} type="button" onClick={()=>assignment(r)}>{r.data.assigneeId?'Release my assignment':'Take this follow-up'}</button>}</>}<p>{statuses[r.data.status]} · Follow-up: {r.data.dueDate||'Not recorded'}</p>{r.sourceStale&&<p>Linked supplement changed — review the original source.</p>}{r.supplement.sourceStale&&<p>Linked claim changed — review the supplement's original source.</p>}</div><button className="button secondary" onClick={()=>onOpen(r)}>Open evidence item</button></article>)}</div>:<p>No evidence items found for these filters and accessible jobs.</p>}{cursor&&<button className="button secondary" disabled={loading} onClick={()=>fetchPage(cursor)}>{loading?'Loading…':'Load more evidence items'}</button>}</>}
 </section>;
}
