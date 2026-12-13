import React,{useEffect,useMemo,useRef,useState} from 'react';
import {bulkFields,mapBulkRows,mapBulkSourceIds,parseBulkCsv} from './lib/bulk-csv.mjs';
import {assertCustomerCrosswalkTargets,parseCustomerCrosswalk,resolvePropertyCustomerIds} from './lib/import-crosswalk.mjs';
import {buildPropertyBatchPlan} from './lib/property-batch-plan.mjs';

const MAX_FILE=5*1024*1024,fields=bulkFields.properties;
const scopeKey=s=>JSON.stringify([s.subject.toLowerCase(),s.tenantId.toLowerCase(),s.entityId.toLowerCase(),[...s.branchIds].map(x=>x.toLowerCase()).sort(),[...s.grants].sort()]);
const say=e=>e?.message||'The request could not be completed.';
async function hash(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');}
function download(name,content){const url=URL.createObjectURL(new Blob([content],{type:'application/json;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}

/** Multi-batch writes are independent; the first save commits the manifest. */
export default function PropertyMultiBatchImport({api,ctx,onFailure}){
 const [source,setSource]=useState(null),[crosswalk,setCrosswalk]=useState(null),[mapping,setMapping]=useState({}),[sourceColumn,setSourceColumn]=useState('');
 const [reviewed,setReviewed]=useState(null),[confirmed,setConfirmed]=useState(false),[attempted,setAttempted]=useState(false),[result,setResult]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[progress,setProgress]=useState({rows:0,batches:0,replayed:0}),[page,setPage]=useState(0);
 const generation=useRef(0),live=useRef(true),operation=useRef(false),pending=useRef(null),scope=scopeKey(ctx),renderScope=useRef(scope);renderScope.current=scope;
 useEffect(()=>{live.current=true;return()=>{live.current=false;generation.current++;};},[]);
 const allowed=ctx.grants.includes('customers:read')&&ctx.grants.includes('properties:read')&&ctx.grants.includes('properties:create');
 const plan=useMemo(()=>{
  if(!source||!crosswalk)return null;
  try{
   const columns=fields.map(f=>mapping[f.key]);if(columns.some(x=>!Number.isInteger(x))||!Number.isInteger(sourceColumn))throw Error('Choose all property columns and the original property ID column.');
   if(new Set([...columns,sourceColumn]).size!==columns.length+1)throw Error('Choose a different source column for each field and original property ID.');
   const ids=mapBulkSourceIds(source,sourceColumn),links=resolvePropertyCustomerIds(source,mapping.customerId,crosswalk.map);
   if(ids.errors.length||links.errors.length)return {errors:[...ids.errors,...links.errors]};
   const translated={...source,rows:source.rows.map((row,index)=>{const copy=[...row];copy[mapping.customerId]=links.ids[index];return copy;})};
   const records=mapBulkRows('properties',translated,mapping);if(records.errors.length)return {errors:records.errors};
   return {rows:records.rows.map((record,index)=>({sourceId:ids.ids[index],record})),links:links.ids,errors:[]};
  }catch(e){return {problem:say(e),errors:[]};}
 },[source,crosswalk,mapping,sourceColumn]);
 function clearReview(){generation.current++;pending.current=null;setReviewed(null);setConfirmed(false);setResult(null);setError('');setProgress({rows:0,batches:0,replayed:0});setPage(0);}
 function reset(){if(operation.current)return;clearReview();setSource(null);setCrosswalk(null);setMapping({});setSourceColumn('');setAttempted(false);}
 async function choose(event,type){const file=event.target.files?.[0];event.target.value='';if(!file||operation.current||attempted)return;operation.current=true;clearReview();const turn=++generation.current;setBusy(true);
  if(type==='csv'){setSource(null);setMapping({});setSourceColumn('');}else setCrosswalk(null);
  try{if(file.size<1||file.size>MAX_FILE)throw Error('Choose a UTF-8 file no larger than 5 MiB.');const bytes=new Uint8Array(await file.arrayBuffer());
   if(type==='csv'){const parsed=parseBulkCsv(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(!parsed.rows.length)throw Error('Choose a CSV with at least one property row.');const digest=await hash(bytes);if(!live.current||turn!==generation.current)return;
    setMapping(Object.fromEntries(fields.map(f=>[f.key,parsed.headers.includes(f.key)?parsed.headers.indexOf(f.key):''])));setSourceColumn(parsed.headers.includes('sourceId')?parsed.headers.indexOf('sourceId'):'');setSource({...parsed,fileSha256:digest,name:file.name});
   }else{const map=parseCustomerCrosswalk(bytes,ctx);if(!live.current||turn!==generation.current)return;setCrosswalk({map,name:file.name});}
  }catch(e){if(live.current&&turn===generation.current)setError(say(e));}finally{operation.current=false;if(live.current&&turn===generation.current)setBusy(false);}
 }
 async function verifyTargets(ids,expected){const identity=await api.session();if(scopeKey(identity)!==expected||!identity.grants.includes('customers:read')||!identity.grants.includes('properties:read')||!identity.grants.includes('properties:create'))throw Error('Your workspace access changed. Refresh and try again.');let fingerprint;
  const customers=await api.list('customers',{expectedScope:identity,onComplete:value=>{fingerprint=value;}});assertCustomerCrosswalkTargets(ids,customers);await api.recheckCatalogs({expectedScope:identity,fingerprints:{customers:fingerprint}});return {identity,fingerprint};
 }
 async function review(){if(operation.current||!allowed||!plan||plan.problem||plan.errors.length||attempted)return;operation.current=true;const turn=++generation.current,expected=scope;setBusy(true);setError('');setConfirmed(false);setReviewed(null);
  try{await verifyTargets(plan.links,expected);const batches=await buildPropertyBatchPlan(source.fileSha256,plan.rows);if(!live.current||turn!==generation.current||renderScope.current!==expected)return;setReviewed({...plan,...batches});setPage(0);}
  catch(e){if(live.current&&turn===generation.current&&renderScope.current===expected){setError(say(e));onFailure(e);}}
  finally{operation.current=false;if(live.current&&turn===generation.current&&renderScope.current===expected)setBusy(false);}
 }
 async function commit(){if(operation.current||!allowed||!reviewed||!confirmed||result)return;operation.current=true;const turn=++generation.current,expected=scope;setBusy(true);setError('');
  const start=pending.current?.next??0;let mappings=pending.current?.mappings??[],confirmedRows=pending.current?.rows??0,replayed=pending.current?.replayed??0;
  try{const {identity,fingerprint}=await verifyTargets(reviewed.links,expected);const send=await api.beginPlannedPropertyImport(ctx);for(let i=start;i<reviewed.chunks.length;i++){
    const chunk=reviewed.chunks[i];await api.recheckCatalogs({expectedScope:identity,fingerprints:{customers:fingerprint}});if(!live.current||turn!==generation.current||renderScope.current!==expected)return;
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
  try{const identity=await api.session();if(scopeKey(identity)!==expected||!identity.grants.includes('customers:read')||!identity.grants.includes('properties:read')||!identity.grants.includes('properties:create'))throw Error('Your workspace access changed. Refresh and try again.');
   let customerFingerprint,propertyFingerprint;const customers=await api.list('customers',{expectedScope:identity,onComplete:value=>{customerFingerprint=value;}});assertCustomerCrosswalkTargets(reviewed.links,customers);
   const records=await api.list('properties',{expectedScope:identity,onComplete:value=>{propertyFingerprint=value;}}),byId=new Map(records.map(r=>[String(r.id).toLowerCase(),r]));
   if(result.mappings.some((item,i)=>{const record=byId.get(item.destinationId.toLowerCase());return !record||typeof record.customerId!=='string'||record.customerId.toLowerCase()!==reviewed.rows[i].record.customerId.toLowerCase();}))throw Error('An imported property or its customer link is no longer available.');
   await api.recheckCatalogs({expectedScope:identity,fingerprints:{customers:customerFingerprint,properties:propertyFingerprint}});if(!live.current||turn!==generation.current||renderScope.current!==expected)return;
   download('roofus-properties-source-crosswalk.json',JSON.stringify({format:'roofus-source-crosswalk-v1',kind:'properties',fileSha256:source.fileSha256,tenantId:ctx.tenantId,entityId:ctx.entityId,mappings:result.mappings},null,2)+'\n');
  }catch(e){if(live.current&&turn===generation.current&&renderScope.current===expected){setError(say(e));onFailure(e);}}finally{operation.current=false;if(live.current&&turn===generation.current&&renderScope.current===expected)setBusy(false);}
 }
 const locked=busy||attempted||!!result,pages=reviewed?Math.ceil(reviewed.rows.length/100):0;
 return <section className="card padded" aria-labelledby="property-multi-import"><h2 id="property-multi-import">Import larger property files</h2>
  <p>Review up to 10,000 properties using a customer crosswalk. Each batch saves independently, so earlier batches remain saved if a later batch fails. After the first batch, the full batch plan is fixed to this file; retry the same file and choices. The browser declares the original file hash; file origin and source completeness are not verified.</p>
  {!allowed?<p>Your access does not permit this import.</p>:<>
   <div className="protected-actions"><label className="button secondary">Choose property CSV<input className="bulk-file-input" type="file" accept=".csv,text/csv" aria-label="Choose property CSV for larger import" disabled={locked} onChange={e=>choose(e,'csv')}/></label><label className="button secondary">Choose customer crosswalk JSON<input className="bulk-file-input" type="file" accept=".json,application/json" aria-label="Choose customer crosswalk JSON for larger import" disabled={locked} onChange={e=>choose(e,'crosswalk')}/></label></div>
   <p>Source IDs retain spaces and leading zeros. Crosswalks are editable and remain in this browser. Different CSV files can create duplicates; existing records are not automatically matched.</p>
   {source&&<p>Property CSV: {source.name} · {source.rows.length.toLocaleString()} rows.</p>}{crosswalk&&<p>Customer crosswalk: {crosswalk.name}.</p>}
   {source&&<div className="bulk-mapping"><label><span className="protected-label">Original property ID</span><select aria-label="Original property ID column for larger import" value={sourceColumn} disabled={locked} onChange={e=>{clearReview();setSourceColumn(e.target.value===''?'':Number(e.target.value));}}><option value="">Choose column</option>{source.headers.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label>
    {fields.map(f=><label key={f.key}><span className="protected-label">{f.key==='customerId'?'Original customer ID':f.label}</span><select aria-label={'Larger import column for '+(f.key==='customerId'?'original customer ID':f.label)} value={mapping[f.key]??''} disabled={locked} onChange={e=>{clearReview();setMapping(old=>({...old,[f.key]:e.target.value===''?'':Number(e.target.value)}));}}><option value="">Choose column</option>{source.headers.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label>)}
   </div>}
   {plan?.problem&&<p role="alert">{plan.problem}</p>}{plan?.errors?.length>0&&<div role="alert"><p>{plan.errors.length.toLocaleString()} values need correction before review.</p><ul>{plan.errors.slice(0,10).map((x,i)=><li key={i}>Property row {x.row-1}: {x.message}</li>)}</ul>{plan.errors.length>10&&<p>Showing the first 10 errors.</p>}</div>}
   {!attempted&&!result&&<button className="button secondary" disabled={busy||!plan||!!plan.problem||!!plan.errors.length} onClick={review}>Review larger property import</button>}
   {reviewed&&<><p>Checked {reviewed.rows.length.toLocaleString()} rows in {reviewed.chunks.length.toLocaleString()} batches. Browse the pages and review the proposed links before saving.</p><div className="protected-actions"><button className="button secondary" disabled={page===0} onClick={()=>setPage(x=>x-1)}>Previous preview page</button><span>Page {page+1} of {pages}</span><button className="button secondary" disabled={page+1>=pages} onClick={()=>setPage(x=>x+1)}>Next preview page</button></div>
    <div className="bulk-preview-scroll"><table><thead><tr><th>Property row</th><th>Original property ID</th><th>Original customer ID</th><th>RoofUs customer ID</th><th>Street address</th><th>City</th><th>State</th><th>ZIP</th></tr></thead><tbody>{reviewed.rows.slice(page*100,page*100+100).map((item,i)=><tr key={page*100+i}><td>{page*100+i+1}</td><td style={{whiteSpace:'pre-wrap'}}>{item.sourceId}</td><td style={{whiteSpace:'pre-wrap'}}>{source.rows[page*100+i][mapping.customerId]}</td><td>{item.record.customerId}</td><td>{item.record.addressLine1}</td><td>{item.record.city}</td><td>{item.record.stateCode}</td><td>{item.record.postalCode}</td></tr>)}</tbody></table></div>
    {!result&&<><label className="crm-check"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>I reviewed these links and understand batches create new property records.</label><button className="button primary" disabled={busy||!confirmed} onClick={commit}>{busy?'Saving…':attempted?'Resume larger property import':'Save larger property import'}</button></>}
   </>}
   {progress.rows>0&&<p role="status">Confirmed {progress.rows.toLocaleString()} of {reviewed.rows.length.toLocaleString()} rows in {progress.batches.toLocaleString()} batches{progress.replayed?` (${progress.replayed.toLocaleString()} previously saved)`:''}.</p>}
   {result&&<><p role="status">Property import complete: {result.rows.toLocaleString()} rows confirmed.</p><p>The crosswalk contains private IDs. Download and store it securely.</p><button className="button secondary" disabled={busy} onClick={exportCrosswalk}>Download larger property crosswalk JSON</button></>}
   {(attempted||result)&&<button className="button secondary" disabled={busy} onClick={reset}>Start another larger property import</button>}
  </>}{error&&<p role="alert">{error}</p>}
 </section>;
}
