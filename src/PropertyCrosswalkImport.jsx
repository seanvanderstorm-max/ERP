import React,{useEffect,useMemo,useRef,useState} from 'react';
import {bulkFields,mapBulkRows,mapBulkSourceIds,parseBulkCsv} from './lib/bulk-csv.mjs';
import {assertCustomerCrosswalkTargets,parseCustomerCrosswalk,resolvePropertyCustomerIds} from './lib/import-crosswalk.mjs';

const MAX_FILE=5*1024*1024,MAX_BODY=200*1024;
const fields=bulkFields.properties;
const scopeKey=s=>JSON.stringify([s.subject.toLowerCase(),s.tenantId.toLowerCase(),s.entityId.toLowerCase(),[...s.branchIds].map(x=>x.toLowerCase()).sort(),[...s.grants].sort()]);
const say=e=>e?.message||'The request could not be completed.';
async function hash(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');}
function download(name,content){const url=URL.createObjectURL(new Blob([content],{type:'application/json;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}

/** One independently atomic reviewed batch. Uploaded source files remain local. */
export default function PropertyCrosswalkImport({api,ctx,onFailure}){
 const [source,setSource]=useState(null),[crosswalk,setCrosswalk]=useState(null),[mapping,setMapping]=useState({}),[sourceColumn,setSourceColumn]=useState('');
 const [reviewed,setReviewed]=useState(null),[confirmed,setConfirmed]=useState(false),[attempted,setAttempted]=useState(false),[result,setResult]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const generation=useRef(0),live=useRef(true),operation=useRef(false),scope=scopeKey(ctx),renderScope=useRef(scope);renderScope.current=scope;
 useEffect(()=>{live.current=true;return()=>{live.current=false;generation.current++;};},[]);
 const allowed=ctx.grants.includes('customers:read')&&ctx.grants.includes('properties:read')&&ctx.grants.includes('properties:create');
 const plan=useMemo(()=>{
  if(!source||!crosswalk)return null;
  try{
   const columns=fields.map(f=>mapping[f.key]);
   if(columns.some(x=>!Number.isInteger(x))||!Number.isInteger(sourceColumn))throw Error('Choose all property columns and the original property ID column.');
   if(new Set([...columns,sourceColumn]).size!==columns.length+1)throw Error('Choose a different source column for each field and original property ID.');
   const ids=mapBulkSourceIds(source,sourceColumn),links=resolvePropertyCustomerIds(source,mapping.customerId,crosswalk.map);
   if(ids.errors.length||links.errors.length)return {errors:[...ids.errors,...links.errors]};
   const translated={...source,rows:source.rows.map((row,index)=>{const copy=[...row];copy[mapping.customerId]=links.ids[index];return copy;})};
   const records=mapBulkRows('properties',translated,mapping);if(records.errors.length)return {errors:records.errors};
   const rows=records.rows.map((record,index)=>({sourceId:ids.ids[index],record}));
   if(new TextEncoder().encode(JSON.stringify({fileSha256:source.fileSha256,rows})).length>MAX_BODY)throw Error('This batch is too large to submit safely. Use a smaller CSV.');
   return {rows,links:links.ids,errors:[]};
  }catch(e){return {problem:say(e),errors:[]};}
 },[source,crosswalk,mapping,sourceColumn]);
 function clearReview(){generation.current++;setReviewed(null);setConfirmed(false);setResult(null);setError('');}
 function reset(){if(operation.current)return;clearReview();setSource(null);setCrosswalk(null);setMapping({});setSourceColumn('');setAttempted(false);}
 async function choose(event,type){const file=event.target.files?.[0];event.target.value='';if(!file||operation.current||attempted)return;operation.current=true;clearReview();const turn=++generation.current;setBusy(true);
  if(type==='csv'){setSource(null);setMapping({});setSourceColumn('');}else setCrosswalk(null);
  try{
   if(file.size<1||file.size>MAX_FILE)throw Error('Choose a UTF-8 file no larger than 5 MiB.');
   const bytes=new Uint8Array(await file.arrayBuffer());
   if(type==='csv'){
    const parsed=parseBulkCsv(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(!parsed.rows.length||parsed.rows.length>100)throw Error('Choose a CSV containing 1 to 100 property rows.');
    const digest=await hash(bytes);if(!live.current||turn!==generation.current)return;
    setMapping(Object.fromEntries(fields.map(f=>[f.key,parsed.headers.includes(f.key)?parsed.headers.indexOf(f.key):''])));setSourceColumn(parsed.headers.includes('sourceId')?parsed.headers.indexOf('sourceId'):'');setSource({...parsed,fileSha256:digest,name:file.name});
   }else{const map=parseCustomerCrosswalk(bytes,ctx);if(!live.current||turn!==generation.current)return;setCrosswalk({map,name:file.name});}
  }catch(e){if(live.current&&turn===generation.current)setError(say(e));}
  finally{operation.current=false;if(live.current&&turn===generation.current)setBusy(false);}
 }
 async function verifyTargets(selected,expected){
  const identity=await api.session();if(scopeKey(identity)!==expected||!identity.grants.includes('customers:read')||!identity.grants.includes('properties:read')||!identity.grants.includes('properties:create'))throw Error('Your workspace access changed. Refresh and try again.');
  let fingerprint;const customers=await api.list('customers',{expectedScope:identity,onComplete:value=>{fingerprint=value;}});assertCustomerCrosswalkTargets(selected.links,customers);await api.recheckCatalogs({expectedScope:identity,fingerprints:{customers:fingerprint}});return identity;
 }
 async function review(){if(operation.current||!allowed||!plan||plan.problem||plan.errors.length||attempted)return;operation.current=true;const turn=++generation.current,expected=scope;setBusy(true);setError('');setConfirmed(false);setReviewed(null);
  try{await verifyTargets(plan,expected);if(!live.current||turn!==generation.current||renderScope.current!==expected)return;setReviewed(plan);}
  catch(e){if(live.current&&turn===generation.current&&renderScope.current===expected){setError(say(e));onFailure(e);}}
  finally{operation.current=false;if(live.current&&turn===generation.current&&renderScope.current===expected)setBusy(false);}
 }
 async function commit(){if(operation.current||!allowed||!reviewed||!confirmed||result)return;operation.current=true;const turn=++generation.current,expected=scope;setBusy(true);setError('');
  try{
   await verifyTargets(reviewed,expected);if(!live.current||turn!==generation.current||renderScope.current!==expected)return;
   const send=await api.beginReviewedPropertyImport(ctx);if(!live.current||turn!==generation.current||renderScope.current!==expected)return;
   setAttempted(true);const out=await send(source.fileSha256,reviewed.rows);
   if(!live.current||turn!==generation.current||renderScope.current!==expected)return;setResult(out);
  }catch(e){if(live.current&&turn===generation.current&&renderScope.current===expected){setError(`${say(e)} If a save was attempted, retry these exact files and choices; a previous attempt may have completed.`);onFailure(e);}}
  finally{operation.current=false;if(live.current&&turn===generation.current&&renderScope.current===expected)setBusy(false);}
 }
 async function exportCrosswalk(){if(operation.current||!result||!source)return;operation.current=true;const turn=++generation.current,expected=scope;setBusy(true);setError('');
  try{
   const identity=await api.session();if(scopeKey(identity)!==expected||!identity.grants.includes('customers:read')||!identity.grants.includes('properties:read')||!identity.grants.includes('properties:create'))throw Error('Your workspace access changed. Refresh and try again.');
   let customerFingerprint,propertyFingerprint;const customers=await api.list('customers',{expectedScope:identity,onComplete:value=>{customerFingerprint=value;}});assertCustomerCrosswalkTargets(reviewed.links,customers);
   const records=await api.list('properties',{expectedScope:identity,onComplete:value=>{propertyFingerprint=value;}}),byId=new Map(records.map(r=>[String(r.id).toLowerCase(),r]));
   if(result.mappings.some((item,i)=>{const record=byId.get(item.destinationId.toLowerCase());return !record||typeof record.customerId!=='string'||record.customerId.toLowerCase()!==reviewed.rows[i].record.customerId.toLowerCase();}))throw Error('An imported property or its customer link is no longer available.');
   await api.recheckCatalogs({expectedScope:identity,fingerprints:{customers:customerFingerprint,properties:propertyFingerprint}});if(!live.current||turn!==generation.current||renderScope.current!==expected)return;
   download('roofus-properties-source-crosswalk.json',JSON.stringify({format:'roofus-source-crosswalk-v1',kind:'properties',fileSha256:source.fileSha256,tenantId:ctx.tenantId,entityId:ctx.entityId,mappings:result.mappings},null,2)+'\n');
  }catch(e){if(live.current&&turn===generation.current&&renderScope.current===expected){setError(say(e));onFailure(e);}}
  finally{operation.current=false;if(live.current&&turn===generation.current&&renderScope.current===expected)setBusy(false);}
 }
 const locked=busy||attempted||!!result;
 return <section className="card padded" aria-labelledby="property-crosswalk-import"><h2 id="property-crosswalk-import">Import properties using customer crosswalk</h2>
  <p>Import up to 100 properties in one atomic batch. Select the original property and customer IDs and review the proposed customer links before saving. The customer crosswalk can be edited; its origin and source-data completeness are not verified. This does not connect to JobNimbus or change accounting.</p>
  {!allowed?<p>Your access does not permit this import.</p>:<>
   <div className="protected-actions"><label className="button secondary">Choose property CSV<input className="bulk-file-input" type="file" accept=".csv,text/csv" aria-label="Choose property CSV for crosswalk import" disabled={locked} onChange={e=>choose(e,'csv')}/></label><label className="button secondary">Choose customer crosswalk JSON<input className="bulk-file-input" type="file" accept=".json,application/json" aria-label="Choose customer crosswalk JSON for property import" disabled={locked} onChange={e=>choose(e,'crosswalk')}/></label></div>
   <p>Files stay in this browser until you explicitly save the reviewed records. Source IDs retain spaces and leading zeros. Each row must have a unique original property ID and a customer ID found in the crosswalk. The importer does not match existing records or deduplicate across files: changing the CSV bytes or source IDs, even for the same properties, can create duplicates. Uploaded file contents do not establish source completeness.</p>
   {source&&<p>Property CSV: {source.name} · {source.rows.length.toLocaleString()} rows.</p>}{crosswalk&&<p>Customer crosswalk: {crosswalk.name}.</p>}
   {source&&<div className="bulk-mapping"><label><span className="protected-label">Original property ID</span><select aria-label="Original property ID column for crosswalk import" value={sourceColumn} disabled={locked} onChange={e=>{clearReview();setSourceColumn(e.target.value===''?'':Number(e.target.value));}}><option value="">Choose column</option>{source.headers.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label>
    {fields.map(f=><label key={f.key}><span className="protected-label">{f.key==='customerId'?'Original customer ID':f.label}</span><select aria-label={'Crosswalk import column for '+(f.key==='customerId'?'original customer ID':f.label)} value={mapping[f.key]??''} disabled={locked} onChange={e=>{clearReview();setMapping(old=>({...old,[f.key]:e.target.value===''?'':Number(e.target.value)}));}}><option value="">Choose column</option>{source.headers.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label>)}
   </div>}
   {plan?.problem&&<p role="alert">{plan.problem}</p>}{plan?.errors?.length>0&&<div role="alert"><p>{plan.errors.length.toLocaleString()} values need correction before review.</p><ul>{plan.errors.slice(0,10).map((x,i)=><li key={i}>Property row {x.row-1}: {x.message}</li>)}</ul></div>}
   {!attempted&&!result&&<button className="button secondary" disabled={busy||!plan||!!plan.problem||!!plan.errors.length} onClick={review}>Review property import</button>}
   {reviewed&&<><p>Checked {reviewed.rows.length.toLocaleString()} property rows against the accessible customer list. Review every row below before saving.</p><div className="bulk-preview-scroll"><table><thead><tr><th>Property row</th><th>Original property ID</th><th>Original customer ID</th><th>RoofUs customer ID</th><th>Street address</th><th>City</th><th>State</th><th>ZIP</th></tr></thead><tbody>{reviewed.rows.map((item,i)=><tr key={i}><td>{i+1}</td><td style={{whiteSpace:'pre-wrap'}}>{item.sourceId}</td><td style={{whiteSpace:'pre-wrap'}}>{source.rows[i][mapping.customerId]}</td><td>{item.record.customerId}</td><td>{item.record.addressLine1}</td><td>{item.record.city}</td><td>{item.record.stateCode}</td><td>{item.record.postalCode}</td></tr>)}</tbody></table></div>
    {!result&&<><label className="crm-check"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>I reviewed these links and understand new property records will be created.</label><button className="button primary" disabled={busy||!confirmed} onClick={commit}>{busy?'Saving…':attempted?'Retry reviewed property import':'Save reviewed properties'}</button></>}
   </>}
   {result&&<><p role="status">Property import complete: {result.accepted.toLocaleString()} records {result.replayed?'were previously saved':'saved'}.</p><p>The crosswalk contains private IDs. Download and store it securely.</p><button className="button secondary" disabled={busy} onClick={exportCrosswalk}>Download property crosswalk JSON</button></>}
   {(attempted||result)&&<button className="button secondary" disabled={busy} onClick={reset}>Start another property import</button>}
  </>}{error&&<p role="alert">{error}</p>}
 </section>;
}
