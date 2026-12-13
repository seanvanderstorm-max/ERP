import React,{useEffect,useRef,useState} from 'react';
import {parseBulkCsv} from './lib/bulk-csv.mjs';
import {parseCustomerCrosswalk,resolvePropertyCustomerIds,assertCustomerCrosswalkTargets} from './lib/import-crosswalk.mjs';

const MAX_BYTES=5*1024*1024;
const scopeKey=s=>JSON.stringify([s.subject.toLowerCase(),s.tenantId.toLowerCase(),s.entityId.toLowerCase(),[...s.branchIds].map(x=>x.toLowerCase()).sort(),[...s.grants].sort()]);

/** Read-only, client-side review. No records or files are submitted for import. */
export default function PropertyRelationshipReview({api,ctx,onFailure}){
 const [source,setSource]=useState(null),[crosswalk,setCrosswalk]=useState(null),[column,setColumn]=useState(''),[result,setResult]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const generation=useRef(0),operation=useRef(false),live=useRef(true),currentScope=scopeKey(ctx),renderScope=useRef(currentScope);renderScope.current=currentScope;
 useEffect(()=>{live.current=true;return()=>{live.current=false;generation.current++;};},[]);
 useEffect(()=>{generation.current++;setSource(null);setCrosswalk(null);setColumn('');setResult(null);setError('');setBusy(false);},[currentScope]);
 function reset(){if(operation.current)return;generation.current++;setSource(null);setCrosswalk(null);setColumn('');setResult(null);setError('');}
 async function choose(event,type){const file=event.target.files?.[0];event.target.value='';if(!file||operation.current)return;operation.current=true;const turn=++generation.current;setBusy(true);setError('');setResult(null);
  if(type==='csv'){setSource(null);setColumn('');}else setCrosswalk(null);
  try{
   if(file.size<1||file.size>MAX_BYTES)throw new Error('Choose a UTF-8 file no larger than 5 MiB.');
   const bytes=new Uint8Array(await file.arrayBuffer());if(!live.current||turn!==generation.current)return;
   if(type==='csv'){
    const parsed=parseBulkCsv(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(!parsed.rows.length)throw new Error('Choose a CSV with at least one property row.');
    setSource({...parsed,name:file.name});
   }else setCrosswalk({map:parseCustomerCrosswalk(bytes,ctx),name:file.name});
  }catch(e){if(live.current&&turn===generation.current)setError(e?.message||'The file could not be read.');}
  finally{operation.current=false;if(live.current&&turn===generation.current)setBusy(false);}
 }
 async function review(){if(operation.current||!source||!crosswalk||column===''||!ctx.grants.includes('customers:read'))return;operation.current=true;const turn=++generation.current,expected=currentScope;setBusy(true);setError('');setResult(null);
  try{
   const resolution=resolvePropertyCustomerIds(source,Number(column),crosswalk.map);
   const identity=await api.session();if(scopeKey(identity)!==expected||!identity.grants.includes('customers:read'))throw new Error('Your workspace access changed. Refresh and try again.');
   let fingerprint;const records=await api.list('customers',{expectedScope:identity,onComplete:value=>{fingerprint=value;}});
   const targets=resolution.ids.filter(Boolean);if(targets.length)assertCustomerCrosswalkTargets(targets,records);
   await api.recheckCatalogs({expectedScope:identity,fingerprints:{customers:fingerprint}});
   if(!live.current||turn!==generation.current||renderScope.current!==expected)return;
   setResult(resolution);
  }catch(e){if(live.current&&turn===generation.current&&renderScope.current===expected){setError(e?.message||'The relationship review could not be completed.');onFailure(e);}}
  finally{operation.current=false;if(live.current&&turn===generation.current&&renderScope.current===expected)setBusy(false);}
 }
 return <section className="card padded" aria-labelledby="property-relationship-review"><h2 id="property-relationship-review">Review property customer links</h2>
  <p>Check original customer IDs in a property CSV against a customer crosswalk for this workspace. Crosswalk files can be edited; their origin and source-data completeness are not verified. This review does not create records, modify files, or prepare an import.</p>
  {!ctx.grants.includes('customers:read')?<p>Your access does not permit reviewing customer links.</p>:<>
   <div className="protected-actions"><label className="button secondary">Choose property CSV<input className="bulk-file-input" type="file" accept=".csv,text/csv" aria-label="Choose property CSV for relationship review" onChange={e=>choose(e,'csv')} disabled={busy}/></label>
    <label className="button secondary">Choose customer crosswalk JSON<input className="bulk-file-input" type="file" accept=".json,application/json" aria-label="Choose customer crosswalk JSON for relationship review" onChange={e=>choose(e,'crosswalk')} disabled={busy}/></label></div>
   <p>Files stay in this browser. Protect the crosswalk because it contains private record IDs. Maximum 5 MiB per file and 10,000 property rows.</p>
   {source&&<p>Property CSV: {source.name} · {source.rows.length.toLocaleString()} rows.</p>}{crosswalk&&<p>Customer crosswalk: {crosswalk.name}.</p>}
   {source&&<label><span className="protected-label">Original customer ID column in property CSV</span><select aria-label="Original customer ID column for relationship review" value={column} disabled={busy} onChange={e=>{setColumn(e.target.value);setResult(null);setError('');}}><option value="">Choose column</option>{source.headers.map((header,index)=><option key={index} value={index}>{header}</option>)}</select></label>}
   <div className="protected-actions"><button className="button primary" onClick={review} disabled={busy||!source||!crosswalk||column===''}>{busy?'Checking…':'Review customer links'}</button><button className="button secondary" onClick={reset} disabled={busy}>Clear review</button></div>
   {result&&<div role="status"><p>Checked {result.ids.length.toLocaleString()} property rows: {(result.ids.length-result.errors.length).toLocaleString()} matched; {result.errors.length.toLocaleString()} need attention. Customer access was checked at review time.</p>
    <div className="bulk-preview-scroll"><table><thead><tr><th>Property row</th><th>Original customer ID</th><th>RoofUs customer ID</th><th>Result</th></tr></thead><tbody>{result.ids.slice(0,10).map((id,i)=><tr key={i}><td>{i+1}</td><td style={{whiteSpace:'pre-wrap'}}>{source.rows[i][Number(column)]}</td><td>{id??'—'}</td><td>{id?'Matched':'Needs attention'}</td></tr>)}</tbody></table></div>{result.ids.length>10&&<p>Showing the first 10 property rows.</p>}
    {result.errors.length>0&&<ul>{result.errors.slice(0,10).map((issue,i)=><li key={i}>Property row {issue.row-1}: {issue.message}</li>)}</ul>}
   </div>}
  </>}{error&&<p role="alert">{error}</p>}
 </section>;
}
