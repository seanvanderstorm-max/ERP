import React,{useEffect,useRef,useState} from 'react';
import {parseBulkCsv} from './lib/bulk-csv.mjs';
import {parseOverlapCrosswalk,buildOverlapIndex,resolveImportOverlap,verifyOverlapTargets} from './lib/import-overlap-review.mjs';

const MAX_FILE=5*1024*1024,MAX_TOTAL=20*1024*1024;
const labels={customers:'Customers',properties:'Properties',jobs:'Jobs'};
const scopeKey=s=>JSON.stringify([s.subject.toLowerCase(),s.tenantId.toLowerCase(),s.entityId.toLowerCase(),[...s.branchIds].map(x=>x.toLowerCase()).sort(),[...s.grants].sort()]);
const say=e=>e?.message||'The overlap check could not be completed.';
const statusLabel={invalid_source:'Invalid original ID',duplicate_candidate:'Repeated ID in this CSV',no_selected_match:'No match in selected crosswalks',matched:'Found in a selected crosswalk',repeated_mapping:'Repeated mapping in selected crosswalks',conflicting_mapping:'Conflicting mappings',shared_target:'Multiple original IDs share a target',target_unavailable:'Target unavailable'};
function reasons(row){const items=[row.status==='matched'&&row.unavailableTarget?'Listed in a selected crosswalk':statusLabel[row.status]??'Needs review'];if(row.duplicateCandidate)items.push('Repeated ID in this CSV');if(row.conflictingMapping&&row.status!=='conflicting_mapping')items.push('Conflicting mappings');if(row.sharedTarget&&row.status!=='shared_target')items.push('Multiple original IDs share a target');if(row.unavailableTarget)items.push('Target unavailable');return items.join('; ');}
const needsReview=row=>row.status!=='no_selected_match'||row.duplicateCandidate||row.conflictingMapping||row.sharedTarget||row.unavailableTarget;

/** Advisory comparison only; selected files never leave the browser. */
export default function ImportOverlapReview({api,ctx,onFailure}){
 const [kind,setKind]=useState('customers'),[source,setSource]=useState(null),[walks,setWalks]=useState(null),[column,setColumn]=useState(''),[ack,setAck]=useState(false),[result,setResult]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const generation=useRef(0),live=useRef(true),operation=useRef(false),scope=scopeKey(ctx),renderScope=useRef(scope);renderScope.current=scope;
 useEffect(()=>{live.current=true;return()=>{live.current=false;generation.current++;};},[]);
 function reset(){if(operation.current)return;generation.current++;setSource(null);setWalks(null);setColumn('');setAck(false);setResult(null);setError('');}
 function changeKind(e){if(operation.current)return;reset();setKind(e.target.value);}
 async function choose(event,type){const files=Array.from(event.target.files??[]);event.target.value='';if(!files.length||operation.current)return;operation.current=true;const turn=++generation.current;setBusy(true);setResult(null);setError('');setAck(false);
  if(type==='csv'){setSource(null);setColumn('');}else setWalks(null);
  try{
   if(type==='csv'){
    const file=files[0];if(file.size<1||file.size>MAX_FILE)throw Error('Choose a UTF-8 CSV no larger than 5 MiB.');
    const bytes=await file.arrayBuffer(),parsed=parseBulkCsv(new TextDecoder('utf-8',{fatal:true}).decode(bytes));if(!parsed.rows.length)throw Error('Choose a CSV with at least one data row.');
    if(!live.current||turn!==generation.current)return;setSource({...parsed,name:file.name});
   }else{
    if(files.length>20||files.some(f=>f.size<1||f.size>MAX_FILE)||files.reduce((n,f)=>n+f.size,0)>MAX_TOTAL)throw Error('Choose 1 to 20 crosswalks, at most 5 MiB each and 20 MiB in total.');
    const arrays=[];for(const file of files){const bytes=new Uint8Array(await file.arrayBuffer());if(!live.current||turn!==generation.current)return;arrays.push(parseOverlapCrosswalk(bytes,ctx,kind));}
    const index=buildOverlapIndex(arrays);if(!live.current||turn!==generation.current)return;setWalks({index,count:files.length});
   }
  }catch(e){if(live.current&&turn===generation.current)setError(say(e));}
  finally{operation.current=false;if(live.current&&turn===generation.current)setBusy(false);}
 }
 async function check(){if(operation.current||!source||!walks||column===''||!ack||!ctx.grants.includes(kind+':read'))return;operation.current=true;const turn=++generation.current,expected=scope;setBusy(true);setResult(null);setError('');
  try{
   const candidate=resolveImportOverlap(source,Number(column),walks.index),identity=await api.session();
   if(scopeKey(identity)!==expected||!identity.grants.includes(kind+':read'))throw Error('Your workspace access changed. Refresh and try again.');
   let fingerprint;const records=await api.list(kind,{expectedScope:identity,onComplete:value=>{fingerprint=value;}});
   const checked=verifyOverlapTargets(candidate,kind,records,identity);await api.recheckCatalogs({expectedScope:identity,fingerprints:{[kind]:fingerprint}});
   if(!live.current||turn!==generation.current||renderScope.current!==expected)return;setResult(checked);
  }catch(e){if(live.current&&turn===generation.current&&renderScope.current===expected){setError(say(e));onFailure(e);}}
  finally{operation.current=false;if(live.current&&turn===generation.current&&renderScope.current===expected)setBusy(false);}
 }
 const rows=result?.rows??[],issues=rows.filter(needsReview),unmatched=rows.length-issues.length;
 return <section className="card padded" aria-labelledby="import-overlap-review"><h2 id="import-overlap-review">Check for IDs in prior imports</h2>
  <p>A match is evidence only from selected editable crosswalk files; an unmatched ID may already exist. Count-only imports and unselected files are not checked. No source/account identity or completeness is verified.</p>
  <label><span className="protected-label">Record type</span><select aria-label="Record type for prior import check" value={kind} disabled={busy} onChange={changeKind}>{Object.keys(labels).map(k=><option key={k} value={k}>{labels[k]}</option>)}</select></label>
  {!ctx.grants.includes(kind+':read')?<p>Your access does not permit checking this record type.</p>:<>
   <div className="protected-actions"><label className="button secondary">Choose candidate CSV<input className="bulk-file-input" type="file" accept=".csv,text/csv" aria-label="Choose candidate CSV for prior import check" onChange={e=>choose(e,'csv')} disabled={busy}/></label><label className="button secondary">Choose prior crosswalks<input className="bulk-file-input" type="file" accept=".json,application/json" multiple aria-label="Choose prior crosswalks for prior import check" onChange={e=>choose(e,'walks')} disabled={busy}/></label></div>
   <p>Files stay in this browser. Choose up to 20 crosswalks, each at most 5 MiB and 20 MiB total; the candidate CSV can contain up to 10,000 rows. Protect files containing private IDs.</p>
   {source&&<p>Candidate CSV: {source.name} · {source.rows.length.toLocaleString()} rows.</p>}{walks&&<p>{walks.count.toLocaleString()} prior crosswalk files selected.</p>}
   {source&&<label><span className="protected-label">Original record ID column</span><select aria-label="Original record ID column for prior import check" value={column} disabled={busy} onChange={e=>{setColumn(e.target.value);setAck(false);setResult(null);setError('');}}><option value="">Choose column</option>{source.headers.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label>}
   <label className="crm-check"><input type="checkbox" checked={ack} disabled={busy} onChange={e=>{setAck(e.target.checked);setResult(null);}}/>I intend to compare IDs from the same source account.</label>
   <div className="protected-actions"><button className="button primary" onClick={check} disabled={busy||!source||!walks||column===''||!ack}>{busy?'Checking…':'Check selected imports'}</button><button className="button secondary" onClick={reset} disabled={busy}>Clear prior import check</button></div>
   {result&&<div role="status"><p>Checked {rows.length.toLocaleString()} rows: {issues.length.toLocaleString()} need review or have a selected match; {unmatched.toLocaleString()} have no selected match and no other flagged issue. This does not confirm that unmatched records are new.</p>
    <div className="bulk-preview-scroll"><table><thead><tr><th>Data row</th><th>Original record ID</th><th>Result</th><th>Candidate RoofUs IDs</th></tr></thead><tbody>{rows.slice(0,10).map((row,i)=><tr key={i}><td>{row.row}</td><td style={{whiteSpace:'pre-wrap'}}>{row.sourceId??'—'}</td><td>{reasons(row)}</td><td>{row.destinationIds?.join(', ')||'—'}</td></tr>)}</tbody></table></div>{rows.length>10&&<p>Showing the first 10 data rows.</p>}
    {issues.length>0&&<><p>Rows to review:</p><ul>{issues.slice(0,10).map((row,i)=><li key={i}>Data row {row.row}: {reasons(row)}</li>)}</ul>{issues.length>10&&<p>Showing the first 10 of {issues.length.toLocaleString()} rows to review.</p>}</>}
   </div>}
  </>}{error&&<p role="alert">{error}</p>}
 </section>;
}
