import React,{useCallback,useEffect,useRef,useState} from 'react';

const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
import PersonalBusinessLists from './PersonalBusinessLists.jsx';
import {businessSearchKinds,hasSearchAccess} from './lib/business-search-kinds.mjs';
const valid=(row,kind,ctx)=>row&&uuid(row.id)&&Number.isSafeInteger(row.revision)&&row.revision>0&&(Object.hasOwn(businessSearchKinds,kind)?typeof row.name==='string'&&typeof row.description==='string'&&(!row.branchId||ctx.branchIds.includes(row.branchId)):kind==='customers'?typeof row.displayName==='string':uuid(row.branchId)&&ctx.branchIds.some(id=>id.toLowerCase()===row.branchId.toLowerCase())&&typeof row.name==='string'&&typeof row.number==='string'&&typeof row.state==='string');
const names={jobs:'Jobs',customers:'Customers',...Object.fromEntries(Object.entries(businessSearchKinds).map(([k,v])=>[k,v.label]))};
const empty=()=>Object.fromEntries(Object.keys(names).map(k=>[k,{items:[],cursor:null}]));

export default function WorkspaceSearch({query,ctx,api,onOpen,onFailure}){
 const [detail,setDetail]=useState(null);
 const [results,setResults]=useState(empty),[loading,setLoading]=useState(false),[loaded,setLoaded]=useState(false),[error,setError]=useState(''),[opening,setOpening]=useState(''),[retry,setRetry]=useState(0);
 const epoch=useRef(0),alive=useRef(true),current=useRef({});const text=query.trim();
 const authority=JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants]);
 current.current={text,authority};
 useEffect(()=>()=>{alive.current=false;epoch.current++;},[]);
 const validate=useCallback((page,kind,after)=>{
  if(!Array.isArray(page?.items)||page.items.length>25||page.items.some(r=>!valid(r,kind,ctx))||!(page.nextCursor===null||uuid(page.nextCursor))||page.nextCursor!==null&&(!page.items.length||page.nextCursor.toLowerCase()!==page.items.at(-1).id.toLowerCase())||page.items.some((r,i)=>i&&r.id.toLowerCase()<=page.items[i-1].id.toLowerCase())||after&&page.items.some(r=>r.id.toLowerCase()<=after.toLowerCase()))throw Error('Search results could not be verified.');
 },[ctx]);
 useEffect(()=>{
  const token=++epoch.current;setDetail(null);setResults(empty());setError('');setLoaded(false);setOpening('');
  if(text.length<2||text.length>100){setLoading(false);return;}
  const kinds=Object.keys(names).filter(kind=>hasSearchAccess(ctx,kind));
  if(!kinds.length){setLoading(false);setLoaded(true);return;}
  setLoading(true);const timer=setTimeout(async()=>{
   try{const pages=await Promise.all(kinds.map(kind=>api.workspaceSearch(text,kind).then(page=>{validate(page,kind,null);return [kind,page];})));
    if(alive.current&&token===epoch.current){const next=empty();for(const [kind,page] of pages)next[kind]={items:page.items,cursor:page.nextCursor};setResults(next);setLoaded(true);}
   }catch(e){if(alive.current&&token===epoch.current){setResults(empty());setLoaded(false);setError(e.status===409?'Records changed while searching. Retry to see the current results.':e.message);onFailure(e);}}
   finally{if(alive.current&&token===epoch.current)setLoading(false);}
  },250);
  return()=>{clearTimeout(timer);epoch.current++;};
 },[text,authority,api,onFailure,validate,retry]);
 async function more(kind){
  const after=results[kind].cursor;if(!after||loading)return;const token=epoch.current;setLoading(true);setError('');
  try{const page=await api.workspaceSearch(text,kind,after);validate(page,kind,after);if(alive.current&&token===epoch.current)setResults(old=>({...old,[kind]:{items:[...old[kind].items,...page.items],cursor:page.nextCursor}}));}
  catch(e){if(alive.current&&token===epoch.current){setResults(empty());setLoaded(false);setError(e.status===409?'Records changed while searching. Retry to see the current results.':e.message);onFailure(e);}}
  finally{if(alive.current&&token===epoch.current)setLoading(false);}
 }
 async function open(kind,row){const token=epoch.current;setOpening(kind+row.id);try{
   if(businessSearchKinds[kind]){
    const session=await api.session();if(authority!==JSON.stringify([session.subject,session.tenantId,session.entityId,session.branchIds,session.grants]))throw Error('Workspace access changed. Refresh search.');
    const record=await api.workspaceSearchRecord(kind,row.id,row.versionId);
    if(record.id!==row.id||record.revision!==row.revision||row.versionId&&record.versionId!==row.versionId)throw Error('The selected record changed. Search again.');
    if(alive.current&&token===epoch.current)setDetail({kind,record});return;
   }
   await onOpen(kind,row,()=>alive.current&&token===epoch.current&&current.current.text===text&&current.current.authority===authority);}catch(e){if(alive.current&&token===epoch.current){setDetail(null);setError(e.message);onFailure(e);}}finally{if(alive.current&&token===epoch.current)setOpening('');}}
 if(detail){const {kind,record}=detail,config=businessSearchKinds[kind];return <section className="card padded" aria-label="Opened search record">
   <button type="button" className="text-button" onClick={()=>setDetail(null)}>Back to search results</button><h2>{config.title(record)}</h2>
   <dl>{config.facts(record).map(([label,value])=><React.Fragment key={label}><dt>{label}</dt><dd>{value}</dd></React.Fragment>)}</dl></section>;}
 return <section className="card padded" aria-label="Workspace search results"><div className="section-head"><div><h2>Search results</h2><p>Find workspace records by name, number or address.</p></div></div>
  <PersonalBusinessLists {...{api,ctx,onFailure}} onOpen={open} query={text} names={names}/>
  {text.length<2?<p>Enter at least two characters to search.</p>:text.length>100?<p>Enter no more than 100 characters.</p>:null}
  {error&&<div className="protected-notice is-error" role="alert">{error} <button type="button" className="button secondary" onClick={()=>setRetry(n=>n+1)}>Retry search</button></div>}
  {loading&&!loaded&&<p role="status">Searching…</p>}
  {loaded&&<><p>Results are a live view, ordered by record ID. Search again after changes to refresh.</p>{Object.keys(names).filter(kind=>hasSearchAccess(ctx,kind)).map(kind=><section key={kind} aria-label={names[kind]+' results'}><h3>{names[kind]}</h3>{results[kind].items.length?<div className="protected-records">{results[kind].items.map(row=><article key={row.id}><div><strong>{kind==='customers'?row.displayName:row.name}</strong><p>{row.description??(kind==='jobs'?`${row.number} · ${row.state}`:`Revision ${row.revision}`)}</p></div><button className="button secondary" disabled={!!opening} onClick={()=>open(kind,row)}>{opening===kind+row.id?'Opening…':businessSearchKinds[kind]?.open??(kind==='jobs'?'Open job':'Open customer')}</button></article>)}</div>:<p>No matching {kind} found.</p>}{results[kind].cursor&&<button className="button secondary" disabled={loading} onClick={()=>more(kind)}>{loading?'Loading…':'Load more '+kind}</button>}</section>)}{!Object.keys(names).some(k=>hasSearchAccess(ctx,k))&&<p>No searchable records are available with your current permissions.</p>}</>}
 </section>;
}
