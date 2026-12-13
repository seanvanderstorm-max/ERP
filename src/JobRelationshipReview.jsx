import React,{useEffect,useRef,useState} from 'react';
import {parseBulkCsv} from './lib/bulk-csv.mjs';
import {parseJobCrosswalk,resolveJobLinks,verifyJobLinkTargets} from './lib/job-relationship-review.mjs';

const MAX_BYTES=5*1024*1024;
const scopeKey=s=>JSON.stringify([s.subject.toLowerCase(),s.tenantId.toLowerCase(),s.entityId.toLowerCase(),[...s.branchIds].map(x=>x.toLowerCase()).sort(),[...s.grants].sort()]);

/** Review explicit links locally. This screen never submits source files or creates records. */
export default function JobRelationshipReview({api,ctx,onFailure}){
 const [source,setSource]=useState(null),[customers,setCustomers]=useState(null),[properties,setProperties]=useState(null),[customerColumn,setCustomerColumn]=useState(''),[propertyColumn,setPropertyColumn]=useState(''),[result,setResult]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const generation=useRef(0),operation=useRef(false),live=useRef(true),currentScope=scopeKey(ctx),renderScope=useRef(currentScope);renderScope.current=currentScope;
 useEffect(()=>{live.current=true;return()=>{live.current=false;generation.current++;};},[]);
 useEffect(()=>{generation.current++;setSource(null);setCustomers(null);setProperties(null);setCustomerColumn('');setPropertyColumn('');setResult(null);setError('');setBusy(false);},[currentScope]);
 function reset(){if(operation.current)return;generation.current++;setSource(null);setCustomers(null);setProperties(null);setCustomerColumn('');setPropertyColumn('');setResult(null);setError('');}
 async function choose(event,type){const file=event.target.files?.[0];event.target.value='';if(!file||operation.current)return;operation.current=true;const turn=++generation.current;setBusy(true);setError('');setResult(null);
  if(type==='jobs'){setSource(null);setCustomerColumn('');setPropertyColumn('');}else if(type==='customers')setCustomers(null);else setProperties(null);
  try{if(file.size<1||file.size>MAX_BYTES)throw new Error('Choose a UTF-8 file no larger than 5 MiB.');
   const bytes=new Uint8Array(await file.arrayBuffer());if(!live.current||turn!==generation.current)return;
   if(type==='jobs'){const parsed=parseBulkCsv(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(!parsed.rows.length)throw new Error('Choose a CSV with at least one job row.');setSource({...parsed,name:file.name});}
   else if(type==='customers')setCustomers({map:parseJobCrosswalk(bytes,ctx,'customers'),name:file.name});
   else setProperties({map:parseJobCrosswalk(bytes,ctx,'properties'),name:file.name});
  }catch(e){if(live.current&&turn===generation.current)setError(e?.message||'The file could not be read.');}
  finally{operation.current=false;if(live.current&&turn===generation.current)setBusy(false);}
 }
 async function review(){if(operation.current||!source||!customers||!properties||customerColumn===''||propertyColumn===''||!ctx.grants.includes('customers:read')||!ctx.grants.includes('properties:read'))return;
  operation.current=true;const turn=++generation.current,expected=currentScope;setBusy(true);setError('');setResult(null);
  try{const resolution=resolveJobLinks(source,Number(customerColumn),Number(propertyColumn),customers.map,properties.map);
   const identity=await api.session();if(scopeKey(identity)!==expected||!identity.grants.includes('customers:read')||!identity.grants.includes('properties:read'))throw new Error('Your workspace access changed. Refresh and try again.');
   let customerFingerprint,propertyFingerprint;
   const customerRecords=await api.list('customers',{expectedScope:identity,onComplete:value=>{customerFingerprint=value;}});
   const propertyRecords=await api.list('properties',{expectedScope:identity,onComplete:value=>{propertyFingerprint=value;}});
   const checked=verifyJobLinkTargets(resolution,customerRecords,propertyRecords);
   await api.recheckCatalogs({expectedScope:identity,fingerprints:{customers:customerFingerprint,properties:propertyFingerprint}});
   if(!live.current||turn!==generation.current||renderScope.current!==expected)return;setResult(checked);
  }catch(e){if(live.current&&turn===generation.current&&renderScope.current===expected){setError(e?.message||'The relationship review could not be completed.');onFailure(e);}}
  finally{operation.current=false;if(live.current&&turn===generation.current&&renderScope.current===expected)setBusy(false);}
 }
 const allowed=ctx.grants.includes('customers:read')&&ctx.grants.includes('properties:read');
 return <section className="card padded" aria-labelledby="job-relationship-review"><h2 id="job-relationship-review">Review job customer and property links</h2>
  <p>Check original customer and property IDs in a job CSV against customer and property crosswalks for this workspace. Crosswalk files can be edited; their origin and source-data completeness are not verified. This review does not create records, modify files, or prepare an import.</p>
  {!allowed?<p>Your access does not permit reviewing customer and property links.</p>:<>
   <div className="protected-actions"><label className="button secondary">Choose job CSV<input className="bulk-file-input" type="file" accept=".csv,text/csv" aria-label="Choose job CSV for relationship review" onChange={e=>choose(e,'jobs')} disabled={busy}/></label>
    <label className="button secondary">Choose customer crosswalk JSON<input className="bulk-file-input" type="file" accept=".json,application/json" aria-label="Choose customer crosswalk JSON for job review" onChange={e=>choose(e,'customers')} disabled={busy}/></label>
    <label className="button secondary">Choose property crosswalk JSON<input className="bulk-file-input" type="file" accept=".json,application/json" aria-label="Choose property crosswalk JSON for job review" onChange={e=>choose(e,'properties')} disabled={busy}/></label></div>
   <p>Files stay in this browser. Protect the crosswalks because they contain private record IDs. Maximum 5 MiB per file and 10,000 job rows. Branch and other job fields are not checked here.</p>
   {source&&<p>Job CSV: {source.name} · {source.rows.length.toLocaleString()} rows.</p>}{customers&&<p>Customer crosswalk: {customers.name}.</p>}{properties&&<p>Property crosswalk: {properties.name}.</p>}
   {source&&<div className="bulk-mapping"><label><span className="protected-label">Original customer ID column in job CSV</span><select aria-label="Original customer ID column for job review" value={customerColumn} disabled={busy} onChange={e=>{setCustomerColumn(e.target.value);setResult(null);setError('');}}><option value="">Choose column</option>{source.headers.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label>
    <label><span className="protected-label">Original property ID column in job CSV</span><select aria-label="Original property ID column for job review" value={propertyColumn} disabled={busy} onChange={e=>{setPropertyColumn(e.target.value);setResult(null);setError('');}}><option value="">Choose column</option>{source.headers.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label></div>}
   <div className="protected-actions"><button className="button primary" onClick={review} disabled={busy||!source||!customers||!properties||customerColumn===''||propertyColumn===''||customerColumn===propertyColumn}>{busy?'Checking…':'Review job links'}</button><button className="button secondary" onClick={reset} disabled={busy}>Clear job review</button></div>
   {result&&<div role="status"><p>Checked {result.rows.length.toLocaleString()} job rows: {result.matched.toLocaleString()} matched; {result.issues.toLocaleString()} need attention. Customer and property access was checked at review time.</p>
    <div className="bulk-preview-scroll"><table><thead><tr><th>Job row</th><th>Original customer ID</th><th>Candidate RoofUs customer ID</th><th>Original property ID</th><th>Candidate RoofUs property ID</th><th>Result</th></tr></thead><tbody>{result.rows.slice(0,10).map((row,i)=><tr key={i}><td>{i+1}</td><td style={{whiteSpace:'pre-wrap'}}>{source.rows[i][Number(customerColumn)]}</td><td>{row.customerId??'—'}</td><td style={{whiteSpace:'pre-wrap'}}>{source.rows[i][Number(propertyColumn)]}</td><td>{row.propertyId??'—'}</td><td>{row.issues.length?row.issues.join('; '):'Matched'}</td></tr>)}</tbody></table></div>{result.rows.length>10&&<p>Showing the first 10 job rows.</p>}
    {result.issues>0&&<><p>Rows needing attention:</p><ul>{result.rows.map((row,index)=>({row,index})).filter(x=>x.row.issues.length).slice(0,10).map(({row,index})=><li key={index}>Job row {index+1}: {row.issues.join('; ')}</li>)}</ul>{result.issues>10&&<p>Showing the first 10 of {result.issues.toLocaleString()} rows needing attention.</p>}</>}
   </div>}
  </>}{error&&<p role="alert">{error}</p>}
 </section>;
}
