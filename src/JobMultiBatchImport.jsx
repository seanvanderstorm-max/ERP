import React,{useEffect,useMemo,useRef,useState} from 'react';
import {bulkFields,mapBulkRows,mapBulkSourceIds,parseBulkCsv} from './lib/bulk-csv.mjs';
import {parseJobCrosswalk,resolveJobLinks,verifyJobLinkTargets} from './lib/job-relationship-review.mjs';
import {buildJobBatchPlan} from './lib/job-batch-plan.mjs';

const MAX_FILE=5*1024*1024;
const fields=bulkFields.jobs.filter(field=>field.key!=='state');
const requiredGrants=['scope:read','customers:read','properties:read','jobs:read','jobs:create'];
const scopeKey=s=>JSON.stringify([s.subject.toLowerCase(),s.tenantId.toLowerCase(),s.entityId.toLowerCase(),[...s.branchIds].map(x=>x.toLowerCase()).sort(),[...s.grants].sort()]);
const say=e=>e?.message||'The request could not be completed.';
async function hash(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');}
function download(name,content){const url=URL.createObjectURL(new Blob([content],{type:'application/json;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}

/** Reviewed batches save independently. Original files stay in the browser. */
export default function JobMultiBatchImport({api,ctx,onFailure}){
 const [source,setSource]=useState(null),[customerWalk,setCustomerWalk]=useState(null),[propertyWalk,setPropertyWalk]=useState(null),[mapping,setMapping]=useState({}),[sourceColumn,setSourceColumn]=useState('');
 const [reviewed,setReviewed]=useState(null),[confirmed,setConfirmed]=useState(false),[attempted,setAttempted]=useState(false),[result,setResult]=useState(null),[branches,setBranches]=useState(null),[progress,setProgress]=useState({rows:0,batches:0,replayed:0}),[page,setPage]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const generation=useRef(0),live=useRef(true),operation=useRef(false),pending=useRef(null),scope=scopeKey(ctx),renderScope=useRef(scope);renderScope.current=scope;
 useEffect(()=>{live.current=true;return()=>{live.current=false;generation.current++;};},[]);
 const allowed=requiredGrants.every(g=>ctx.grants.includes(g));
 const plan=useMemo(()=>{
  if(!source||!customerWalk||!propertyWalk)return null;
  try{
   const columns=fields.map(f=>mapping[f.key]);
   if(columns.some(x=>!Number.isInteger(x))||!Number.isInteger(sourceColumn))throw Error('Choose all job columns and the original job ID column.');
   if(new Set([...columns,sourceColumn]).size!==columns.length+1)throw Error('Choose a different source column for each field and original job ID.');
   const ids=mapBulkSourceIds(source,sourceColumn),links=resolveJobLinks(source,mapping.customerId,mapping.propertyId,customerWalk.map,propertyWalk.map);
   const errors=[...ids.errors];links.rows.forEach((r,index)=>r.issues.forEach(message=>errors.push({row:index+2,message})));
   if(errors.length)return {errors};
   const translated={...source,rows:source.rows.map((row,index)=>{const copy=[...row];copy[mapping.customerId]=links.rows[index].customerId;copy[mapping.propertyId]=links.rows[index].propertyId;return copy;})};
   const records=mapBulkRows('jobs',translated,mapping);if(records.errors.length)return {errors:records.errors};
   const rows=records.rows.map((record,index)=>({sourceId:ids.ids[index],record:{...record,state:'draft'}}));
   return {rows,links,errors:[]};
  }catch(e){return {problem:say(e),errors:[]};}
 },[source,customerWalk,propertyWalk,mapping,sourceColumn]);
 function clearReview(){generation.current++;pending.current=null;setReviewed(null);setConfirmed(false);setResult(null);setError('');setProgress({rows:0,batches:0,replayed:0});setPage(0);}
 function reset(){if(operation.current)return;clearReview();setSource(null);setCustomerWalk(null);setPropertyWalk(null);setMapping({});setSourceColumn('');setAttempted(false);setBranches(null);}
 async function showBranches(){if(operation.current||!allowed)return;operation.current=true;const turn=++generation.current,expected=scope;setBusy(true);setError('');setBranches(null);
  try{const identity=await api.session();if(scopeKey(identity)!==expected||!requiredGrants.every(g=>identity.grants.includes(g)))throw Error('Your workspace access changed. Refresh and try again.');
   const data=await api.scope(),assigned=new Set(identity.branchIds.map(id=>id.toLowerCase())),seen=new Set(),uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
   if(!Array.isArray(data?.branches)||data.branches.some(b=>{if(!b||typeof b.id!=='string'||!uuid.test(b.id)||!assigned.has(b.id.toLowerCase())||seen.has(b.id.toLowerCase())||typeof b.name!=='string'||!b.name.trim())return true;seen.add(b.id.toLowerCase());return false;}))throw Error('Your active branches could not be verified.');
   const latest=await api.session();if(scopeKey(latest)!==expected||!requiredGrants.every(g=>latest.grants.includes(g)))throw Error('Your workspace access changed. Refresh and try again.');
   if(!live.current||turn!==generation.current||renderScope.current!==expected)return;setBranches(data.branches.map(b=>({id:b.id.toLowerCase(),name:b.name})));
  }catch(e){if(live.current&&turn===generation.current&&renderScope.current===expected){setError(say(e));onFailure(e);}}
  finally{operation.current=false;if(live.current&&turn===generation.current&&renderScope.current===expected)setBusy(false);}
 }
 async function choose(event,type){const file=event.target.files?.[0];event.target.value='';if(!file||operation.current||attempted)return;operation.current=true;clearReview();const turn=++generation.current;setBusy(true);
  if(type==='csv'){setSource(null);setMapping({});setSourceColumn('');}else if(type==='customers')setCustomerWalk(null);else setPropertyWalk(null);
  try{
   if(file.size<1||file.size>MAX_FILE)throw Error('Choose a UTF-8 file no larger than 5 MiB.');
   const bytes=new Uint8Array(await file.arrayBuffer());
   if(type==='csv'){
    const parsed=parseBulkCsv(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(!parsed.rows.length)throw Error('Choose a CSV with at least one job row.');
    const digest=await hash(bytes);if(!live.current||turn!==generation.current)return;
    setMapping(Object.fromEntries(fields.map(f=>[f.key,parsed.headers.includes(f.key)?parsed.headers.indexOf(f.key):''])));setSourceColumn(parsed.headers.includes('sourceId')?parsed.headers.indexOf('sourceId'):'');setSource({...parsed,fileSha256:digest,name:file.name});
   }else{const map=parseJobCrosswalk(bytes,ctx,type);if(!live.current||turn!==generation.current)return;if(type==='customers')setCustomerWalk({map,name:file.name});else setPropertyWalk({map,name:file.name});}
  }catch(e){if(live.current&&turn===generation.current)setError(say(e));}
  finally{operation.current=false;if(live.current&&turn===generation.current)setBusy(false);}
 }
 async function verifyTargets(selected,expected){
  const identity=await api.session();if(scopeKey(identity)!==expected||!requiredGrants.every(g=>identity.grants.includes(g)))throw Error('Your workspace access changed. Refresh and try again.');
  const scopeData=await api.scope();if(!Array.isArray(scopeData?.branches))throw Error('Your active branches could not be verified.');
  const branches=new Set(scopeData.branches.map(b=>String(b.id).toLowerCase()));
  if(selected.rows.some(row=>!branches.has(row.record.branchId.toLowerCase())||!identity.branchIds.some(id=>id.toLowerCase()===row.record.branchId.toLowerCase())))throw Error('A selected branch is no longer available.');
  let customerFingerprint,propertyFingerprint;
  const customers=await api.list('customers',{expectedScope:identity,onComplete:value=>{customerFingerprint=value;}});
  const properties=await api.list('properties',{expectedScope:identity,onComplete:value=>{propertyFingerprint=value;}});
  const checked=verifyJobLinkTargets(selected.links,customers,properties);if(checked.issues)throw Error('A customer or property link is unavailable or no longer matches.');
  await api.recheckCatalogs({expectedScope:identity,fingerprints:{customers:customerFingerprint,properties:propertyFingerprint}});return {identity,customerFingerprint,propertyFingerprint};
 }
 async function review(){if(operation.current||!allowed||!plan||plan.problem||plan.errors.length||attempted)return;operation.current=true;const turn=++generation.current,expected=scope;setBusy(true);setError('');setConfirmed(false);setReviewed(null);
  try{await verifyTargets(plan,expected);const batches=await buildJobBatchPlan(source.fileSha256,plan.rows);if(!live.current||turn!==generation.current||renderScope.current!==expected)return;setReviewed({...plan,...batches});setPage(0);}
  catch(e){if(live.current&&turn===generation.current&&renderScope.current===expected){setError(say(e));onFailure(e);}}
  finally{operation.current=false;if(live.current&&turn===generation.current&&renderScope.current===expected)setBusy(false);}
 }
 async function commit(){if(operation.current||!allowed||!reviewed||!confirmed||result)return;operation.current=true;const turn=++generation.current,expected=scope;setBusy(true);setError('');
  const start=pending.current?.next??0;let mappings=pending.current?.mappings??[],confirmedRows=pending.current?.rows??0,replayed=pending.current?.replayed??0;
  try{const {identity,customerFingerprint,propertyFingerprint}=await verifyTargets(reviewed,expected);const send=await api.beginPlannedJobImport(ctx);for(let i=start;i<reviewed.chunks.length;i++){
    const chunk=reviewed.chunks[i];await api.recheckCatalogs({expectedScope:identity,fingerprints:{customers:customerFingerprint,properties:propertyFingerprint}});if(!live.current||turn!==generation.current||renderScope.current!==expected)return;
    pending.current={next:i,rows:confirmedRows,replayed,mappings};setAttempted(true);const out=await send(source.fileSha256,reviewed.manifest,i,chunk);
    if(!live.current||turn!==generation.current||renderScope.current!==expected)return;
    const prior=new Set(mappings.map(x=>x.destinationId.toLowerCase()));if(out.mappings.some(x=>prior.has(x.destinationId.toLowerCase())))throw Error('The import crosswalk could not be verified. Retry the same file.');
    mappings=[...mappings,...out.mappings];confirmedRows+=out.accepted;if(out.replayed)replayed+=out.accepted;pending.current={next:i+1,rows:confirmedRows,replayed,mappings};setProgress({rows:confirmedRows,batches:i+1,replayed});
   }
   if(live.current&&turn===generation.current&&renderScope.current===expected){pending.current=null;setResult({rows:confirmedRows,mappings});}
  }catch(e){if(live.current&&turn===generation.current&&renderScope.current===expected){setError(`${say(e)} Earlier confirmed batches remain saved. Retry the same file and choices; the last batch may also have completed.`);onFailure(e);}}
  finally{operation.current=false;if(live.current&&turn===generation.current&&renderScope.current===expected)setBusy(false);}
 }
 async function exportCrosswalk(){if(operation.current||!result||!source||!reviewed||result.mappings.length!==reviewed.rows.length)return;operation.current=true;const turn=++generation.current,expected=scope;setBusy(true);setError('');
  try{
   const {identity}=await verifyTargets(reviewed,expected);let customerFingerprint,propertyFingerprint,jobFingerprint;
   const customers=await api.list('customers',{expectedScope:identity,onComplete:value=>{customerFingerprint=value;}}),properties=await api.list('properties',{expectedScope:identity,onComplete:value=>{propertyFingerprint=value;}}),jobs=await api.list('jobs',{expectedScope:identity,onComplete:value=>{jobFingerprint=value;}});
   if(verifyJobLinkTargets(reviewed.links,customers,properties).issues)throw Error('A customer or property link is no longer available.');
   const byId=new Map(jobs.map(r=>[String(r.id).toLowerCase(),r]));
   if(result.mappings.some((item,i)=>{const actual=byId.get(item.destinationId.toLowerCase()),expectedRow=reviewed.rows[i].record;return !actual||actual.state==='archived'||!['draft','ready'].includes(actual.state)||typeof actual.branchId!=='string'||actual.branchId.toLowerCase()!==expectedRow.branchId.toLowerCase()||typeof actual.customerId!=='string'||actual.customerId.toLowerCase()!==expectedRow.customerId.toLowerCase()||typeof actual.propertyId!=='string'||actual.propertyId.toLowerCase()!==expectedRow.propertyId.toLowerCase();}))throw Error('An imported job or its links are no longer available.');
   await api.recheckCatalogs({expectedScope:identity,fingerprints:{customers:customerFingerprint,properties:propertyFingerprint,jobs:jobFingerprint}});if(!live.current||turn!==generation.current||renderScope.current!==expected)return;
   download('roofus-jobs-source-crosswalk.json',JSON.stringify({format:'roofus-source-crosswalk-v1',kind:'jobs',fileSha256:source.fileSha256,tenantId:ctx.tenantId,entityId:ctx.entityId,mappings:result.mappings},null,2)+'\n');
  }catch(e){if(live.current&&turn===generation.current&&renderScope.current===expected){setError(say(e));onFailure(e);}}
  finally{operation.current=false;if(live.current&&turn===generation.current&&renderScope.current===expected)setBusy(false);}
 }
 const locked=busy||attempted||!!result,pages=reviewed?Math.ceil(reviewed.rows.length/100):0;
 return <section className="card padded" aria-labelledby="job-multi-import"><h2 id="job-multi-import">Import larger draft job files</h2>
  <p>Import up to 10,000 draft jobs in separate batches. Earlier batches remain saved if a later batch fails. After the first batch the complete plan is fixed: retry the same file, crosswalks and column choices. Each job must name an existing RoofUs branch ID in the CSV. Customer and property crosswalks can be edited; their origin and source-data completeness are not verified. This does not connect to JobNimbus or change accounting.</p>
  {!allowed?<p>Your access does not permit this import.</p>:<>
   <div className="protected-actions"><button className="button secondary" disabled={busy} onClick={showBranches}>Show available RoofUs branches</button></div>
   {branches&&<div><p>Available when checked; branch access is verified again before saving. Copy the appropriate ID into each CSV row.</p>{branches.length?<ul>{branches.map(branch=><li key={branch.id}>{branch.name}: <code>{branch.id}</code></li>)}</ul>:<p>No active branches are currently available.</p>}</div>}
   <div className="protected-actions"><label className="button secondary">Choose job CSV<input className="bulk-file-input" type="file" accept=".csv,text/csv" aria-label="Choose job CSV for larger import" disabled={locked} onChange={e=>choose(e,'csv')}/></label><label className="button secondary">Choose customer crosswalk JSON<input className="bulk-file-input" type="file" accept=".json,application/json" aria-label="Choose customer crosswalk JSON for larger job import" disabled={locked} onChange={e=>choose(e,'customers')}/></label><label className="button secondary">Choose property crosswalk JSON<input className="bulk-file-input" type="file" accept=".json,application/json" aria-label="Choose property crosswalk JSON for larger job import" disabled={locked} onChange={e=>choose(e,'properties')}/></label></div>
   <p>Files stay in this browser until you explicitly save the reviewed records. Original IDs retain spaces and leading zeros. Changing the CSV bytes or source IDs, even for the same jobs, can create duplicates; existing records are not automatically matched.</p>
   {source&&<p>Job CSV: {source.name} · {source.rows.length.toLocaleString()} rows.</p>}{customerWalk&&<p>Customer crosswalk: {customerWalk.name}.</p>}{propertyWalk&&<p>Property crosswalk: {propertyWalk.name}.</p>}
   {source&&<div className="bulk-mapping"><label><span className="protected-label">Original job ID</span><select aria-label="Original job ID column for larger import" value={sourceColumn} disabled={locked} onChange={e=>{clearReview();setSourceColumn(e.target.value===''?'':Number(e.target.value));}}><option value="">Choose column</option>{source.headers.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label>
    {fields.map(f=><label key={f.key}><span className="protected-label">{f.key==='customerId'?'Original customer ID':f.key==='propertyId'?'Original property ID':f.key==='branchId'?'Existing RoofUs branch ID':f.label}</span><select aria-label={'Larger job import column for '+(f.key==='customerId'?'original customer ID':f.key==='propertyId'?'original property ID':f.key==='branchId'?'RoofUs branch ID':f.label)} value={mapping[f.key]??''} disabled={locked} onChange={e=>{clearReview();setMapping(old=>({...old,[f.key]:e.target.value===''?'':Number(e.target.value)}));}}><option value="">Choose column</option>{source.headers.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label>)}
   </div>}
   {plan?.problem&&<p role="alert">{plan.problem}</p>}{plan?.errors?.length>0&&<div role="alert"><p>{plan.errors.length.toLocaleString()} values need correction before review.</p><ul>{plan.errors.slice(0,10).map((x,i)=><li key={i}>Job row {x.row-1}: {x.message}</li>)}</ul></div>}
   {!attempted&&!result&&<button className="button secondary" disabled={busy||!plan||!!plan.problem||!!plan.errors.length} onClick={review}>Review larger draft job import</button>}
   {reviewed&&<><p>Checked {reviewed.rows.length.toLocaleString()} job rows in {reviewed.chunks.length.toLocaleString()} batches. Browse all pages and review the proposed links before saving.</p><div className="protected-actions"><button className="button secondary" disabled={page===0} onClick={()=>setPage(x=>x-1)}>Previous job preview page</button><span>Page {page+1} of {pages}</span><button className="button secondary" disabled={page+1>=pages} onClick={()=>setPage(x=>x+1)}>Next job preview page</button></div><div className="bulk-preview-scroll"><table><thead><tr><th>Job row</th><th>Original job ID</th><th>Original customer ID</th><th>RoofUs customer ID</th><th>Original property ID</th><th>RoofUs property ID</th><th>RoofUs branch ID</th><th>Job number</th><th>Job name</th><th>State</th></tr></thead><tbody>{reviewed.rows.slice(page*100,page*100+100).map((item,i)=><tr key={page*100+i}><td>{page*100+i+1}</td><td style={{whiteSpace:'pre-wrap'}}>{item.sourceId}</td><td style={{whiteSpace:'pre-wrap'}}>{source.rows[page*100+i][mapping.customerId]}</td><td>{item.record.customerId}</td><td style={{whiteSpace:'pre-wrap'}}>{source.rows[page*100+i][mapping.propertyId]}</td><td>{item.record.propertyId}</td><td>{item.record.branchId}</td><td>{item.record.number}</td><td>{item.record.name}</td><td>draft</td></tr>)}</tbody></table></div>
    {!result&&<><label className="crm-check"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>I reviewed these links and understand batches create new draft jobs.</label><button className="button primary" disabled={busy||!confirmed} onClick={commit}>{busy?'Saving…':attempted?'Resume larger job import':'Save larger draft job import'}</button></>}
   </>}
   {progress.rows>0&&<p role="status">Confirmed {progress.rows.toLocaleString()} of {reviewed.rows.length.toLocaleString()} rows in {progress.batches.toLocaleString()} batches{progress.replayed?` (${progress.replayed.toLocaleString()} previously saved)`:''}.</p>}
   {result&&<><p role="status">Job import complete: {result.rows.toLocaleString()} rows confirmed.</p><p>The crosswalk contains private IDs. Download and store it securely.</p><button className="button secondary" disabled={busy} onClick={exportCrosswalk}>Download larger job crosswalk JSON</button></>}
   {(attempted||result)&&<button className="button secondary" disabled={busy} onClick={reset}>Start another larger job import</button>}
  </>}{error&&<p role="alert">{error}</p>}
 </section>;
}
