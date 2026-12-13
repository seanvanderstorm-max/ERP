import React,{useEffect,useMemo,useRef,useState} from 'react';
import {parseBulkCsv} from './lib/bulk-csv.mjs';
import {prepareReceiptReview,mergeReceiptReview,filterReceiptReview,filterRepeatedReceiptReview,findReceiptReviewPositions} from './lib/receipt-overlap-review.mjs';
import {receiptReviewReport} from './lib/receipt-review-report.mjs';
import {WorkspaceError} from './lib/workspace-api.mjs';

const MAX_FILE=5*1024*1024;
const names={customers:'Customers',properties:'Properties',jobs:'Jobs'};
const scopeKey=s=>JSON.stringify([s.subject.toLowerCase(),s.tenantId.toLowerCase(),s.entityId.toLowerCase(),[...s.branchIds].map(x=>x.toLowerCase()).sort(),[...s.grants].sort()]);
const say=e=>e?.message||'The receipt review could not be completed.';

/** Advisory, current-scope comparison; source files stay in the browser. */
export default function ReceiptOverlapReview({api,ctx,onFailure}){
 const [kind,setKind]=useState('customers'),[source,setSource]=useState(null),[column,setColumn]=useState(''),[result,setResult]=useState(null),[completedAt,setCompletedAt]=useState(null),[filter,setFilter]=useState('all'),[repeatedOnly,setRepeatedOnly]=useState(false),[page,setPage]=useState(0),[searchId,setSearchId]=useState(''),[foundIndex,setFoundIndex]=useState(-1),[targetRow,setTargetRow]=useState(null),[busy,setBusy]=useState(false),[reviewing,setReviewing]=useState(false),[progress,setProgress]=useState(null),[error,setError]=useState('');
 const scope=scopeKey(ctx),currentScope=useRef(scope),currentFilter=useRef(filter),currentRepeated=useRef(repeatedOnly),generation=useRef(0),operation=useRef(null),live=useRef(true);currentScope.current=scope;currentFilter.current=filter;currentRepeated.current=repeatedOnly;
 const targetRef=useRef(null),[focusRequest,setFocusRequest]=useState(0);
 useEffect(()=>{live.current=true;return()=>{live.current=false;generation.current++;};},[]);
 useEffect(()=>{generation.current++;operation.current=null;setSource(null);setColumn('');setResult(null);setCompletedAt(null);setFilter('all');setRepeatedOnly(false);setPage(0);setSearchId('');setFoundIndex(-1);setTargetRow(null);setBusy(false);setReviewing(false);setProgress(null);setError('');},[scope]);
 useEffect(()=>{if(targetRow!==null)targetRef.current?.focus();},[targetRow,page,focusRequest]);
 const allowed=ctx.grants.includes(kind+':read')&&ctx.grants.includes(kind+':create')&&ctx.branchIds.length>0;
 function clearSearch(){setSearchId('');setFoundIndex(-1);setTargetRow(null);}
 function clear(){generation.current++;setResult(null);setCompletedAt(null);setFilter('all');setRepeatedOnly(false);setPage(0);clearSearch();setProgress(null);setError('');}
 function changeKind(event){if(operation.current)return;clear();setSource(null);setColumn('');setKind(event.target.value);}
 async function choose(event){const file=event.target.files?.[0];event.target.value='';if(!file||operation.current)return;
  clear();setSource(null);setColumn('');const token=Symbol(),turn=++generation.current,expected=scope;operation.current=token;setBusy(true);
  try{if(file.size<1||file.size>MAX_FILE)throw Error('Choose a UTF-8 CSV no larger than 5 MiB.');
   const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()),parsed=parseBulkCsv(text);if(!parsed.rows.length)throw Error('Choose a CSV with at least one data row.');
   if(!live.current||turn!==generation.current||currentScope.current!==expected)return;setSource({...parsed,name:file.name});setColumn(parsed.headers.includes('sourceId')?parsed.headers.indexOf('sourceId'):'');
  }catch(e){if(live.current&&turn===generation.current&&currentScope.current===expected)setError(say(e));}
  finally{if(operation.current===token){operation.current=null;if(live.current&&turn===generation.current&&currentScope.current===expected)setBusy(false);}}
 }
 async function review(){if(operation.current||!allowed||!source||column==='')return;
  clear();const token=Symbol(),turn=++generation.current,expected=scope;operation.current=token;setBusy(true);setReviewing(true);
  try{const plan=prepareReceiptReview(source,Number(column)),answers=[],request=await api.beginReceiptOverlapReview(ctx,kind);
   for(let i=0;i<plan.chunks.length;i++){
    if(!live.current||turn!==generation.current||currentScope.current!==expected)return;
    const out=await request.send(plan.chunks[i]);
    if(!live.current||turn!==generation.current||currentScope.current!==expected)return;
    answers.push(...out);setProgress({checked:i+1,total:plan.chunks.length});
   }
   await request.finish();const rows=mergeReceiptReview(plan.rows,answers);if(!live.current||turn!==generation.current||currentScope.current!==expected)return;setResult(rows);setCompletedAt(new Date().toISOString());setPage(0);
  }catch(e){if(live.current&&turn===generation.current&&currentScope.current===expected){setError(e?.status===503?'The review did not finish, so no conclusions are available. The history may be too large to check in time or the service may be unavailable. Try the selected-crosswalk review or contact support.':say(e));onFailure?.(e);}}
  finally{if(operation.current===token){operation.current=null;if(live.current&&turn===generation.current&&currentScope.current===expected){setBusy(false);setReviewing(false);}}}
 }
 async function downloadReport(format,selection='all',repeat=false){if(operation.current||!allowed||!result||!completedAt||repeat&&(!repeatedOnly||selection!==filter||!shown.length)||!repeat&&selection!=='all'&&(selection!==filter||!statusShown.length))return;
  const token=Symbol(),turn=++generation.current,expected=scope;operation.current=token;setBusy(true);setError('');
  try{const identity=await api.session();if(scopeKey(identity)!==expected||!identity.grants.includes(kind+':read')||!identity.grants.includes(kind+':create')||!identity.branchIds.length)throw new WorkspaceError(403,'Your workspace access changed. Refresh and try again.');
   if(!live.current||turn!==generation.current||currentScope.current!==expected||(repeat||selection!=='all')&&currentFilter.current!==selection||repeat&&!currentRepeated.current)return;
   const text=receiptReviewReport({kind,tenantId:identity.tenantId,entityId:identity.entityId,completedAt,exportedAt:new Date().toISOString(),rows:result},format,selection,repeat);
   const suffix=repeat?`repeated-ids-${selection.replaceAll('_','-')}-partial-review`:selection==='all'?'advisory-review':selection==='possible_match'?'possible-matches-partial-review':'no-visible-match-partial-review';
   const url=URL.createObjectURL(new Blob([text],{type:format==='json'?'application/json;charset=utf-8':'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=`roofus-${kind}-${suffix}.${format}`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){if(live.current&&turn===generation.current&&currentScope.current===expected){if(e.status===401||e.status===403){setResult(null);setCompletedAt(null);setFilter('all');setRepeatedOnly(false);setPage(0);clearSearch();setProgress(null);}setError(say(e));onFailure?.(e);}}
  finally{if(operation.current===token){operation.current=null;if(live.current&&turn===generation.current&&currentScope.current===expected)setBusy(false);}}
 }
 const matches=useMemo(()=>result?.filter(row=>row.status==='possible_match').length??0,[result]);
 const statusShown=useMemo(()=>result?filterReceiptReview(result,filter):[],[result,filter]);
 const shown=useMemo(()=>repeatedOnly?filterRepeatedReceiptReview(statusShown,result??[]):statusShown,[result,statusShown,repeatedOnly]),pages=Math.ceil(shown.length/100);
 const found=useMemo(()=>findReceiptReviewPositions(shown,searchId),[shown,searchId]);
 function nextFound(){if(busy||!found.length)return;const index=(foundIndex+1)%found.length,position=found[index];setFoundIndex(index);setTargetRow(shown[position].row);setPage(Math.floor(position/100));setFocusRequest(n=>n+1);}
 function turnPage(delta){setFoundIndex(-1);setTargetRow(null);setPage(p=>p+delta);}
 return <section className="card padded" aria-labelledby="receipt-overlap-review"><h2 id="receipt-overlap-review">Review IDs from saved import records</h2>
  <p>Compare original IDs with retained mapped import records currently visible to you. Each batch is checked separately and results can change while checking; this is not a single snapshot. The same ID may belong to unrelated source accounts, which are not verified. A possible match does not prove a duplicate.</p>
  <p>Count-only imports, missing or inaccessible records, and imports from other systems may not be included. No visible match does not mean it is safe to import. This review does not block or create records. Large histories can take longer or time out; if the check cannot finish, it returns no results.</p>
  <label><span className="protected-label">Record type</span><select aria-label="Record type for saved import review" value={kind} disabled={busy} onChange={changeKind}>{Object.keys(names).map(k=><option key={k} value={k}>{names[k]}</option>)}</select></label>
  {!allowed?<p>Your access does not permit this review.</p>:<>
   <div className="protected-actions"><label className="button secondary">Choose CSV<input className="bulk-file-input" type="file" accept=".csv,text/csv" aria-label="Choose CSV for saved import review" onChange={choose} disabled={busy}/></label></div>
   <p>The CSV stays in your browser. The selected original IDs are sent to the server for this check. Up to 10,000 rows and 5 MiB.</p>
   {source&&<><p>CSV: {source.name} · {source.rows.length.toLocaleString()} rows.</p><label><span className="protected-label">Original record ID column</span><select aria-label="Original ID column for saved import review" value={column} disabled={busy} onChange={e=>{clear();setColumn(e.target.value===''?'':Number(e.target.value));}}><option value="">Choose column</option>{source.headers.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label></>}
   <div className="protected-actions"><button className="button primary" onClick={review} disabled={busy||!source||column===''}>{reviewing?'Checking…':'Check saved import records'}</button></div>
   {reviewing&&progress&&<p role="status">Checked {progress.checked} of {progress.total} batches.</p>}
   {result&&<div role="status"><p>Checked {result.length.toLocaleString()} rows: {matches.toLocaleString()} possible matches, {(result.length-matches).toLocaleString()} without a visible match. Results are advisory and may change.</p>
    <p>The full-report buttons below include all {result.length.toLocaleString()} reviewed rows, regardless of the filter. Reports contain private original IDs and historical results. Access is checked again before download, but matches are not rechecked. Times use this device's clock. Store reports securely. JSON preserves exact IDs; spreadsheet CSV adds an apostrophe to values that could be interpreted as formulas.</p>
    <div className="protected-actions"><button className="button secondary" disabled={busy} onClick={()=>downloadReport('json')}>Download exact review JSON</button><button className="button secondary" disabled={busy} onClick={()=>downloadReport('csv')}>Download spreadsheet review CSV</button></div>
    <label><span className="protected-label">Show results</span><select aria-label="Filter saved import review results" value={filter} disabled={busy} onChange={e=>{if(operation.current)return;setFilter(e.target.value);setPage(0);clearSearch();}}><option value="all">All reviewed rows ({result.length.toLocaleString()})</option><option value="possible_match">Possible matches ({matches.toLocaleString()})</option><option value="no_visible_match">No visible match ({(result.length-matches).toLocaleString()})</option></select></label>
    <label className="crm-check"><input type="checkbox" aria-label="Show only repeated original IDs" checked={repeatedOnly} disabled={busy} onChange={e=>{if(operation.current)return;setRepeatedOnly(e.target.checked);setPage(0);clearSearch();}}/> Show only repeated original IDs</label>
    <p>Repeated IDs appear more than once in this CSV, with exact spaces and letter case. Repetition does not prove a duplicate record. Full and status-filtered downloads still include all rows in their named report.</p>
    <p>Showing {shown.length.toLocaleString()} of {result.length.toLocaleString()} reviewed rows.</p>
    {repeatedOnly&&<><p>Repeated-ID view downloads are partial: they include all {shown.length.toLocaleString()} displayed-view rows across every page, matching the selected status and IDs repeated anywhere in the reviewed CSV. Other reviewed rows are omitted.</p><div className="protected-actions"><button className="button secondary" disabled={busy||!shown.length} onClick={()=>downloadReport('json',filter,true)}>Download repeated-ID view JSON</button><button className="button secondary" disabled={busy||!shown.length} onClick={()=>downloadReport('csv',filter,true)}>Download repeated-ID view CSV</button></div></>}
    <label><span className="protected-label">Find an exact original ID</span><textarea aria-label="Exact original ID to find" rows="2" maxLength={512} value={searchId} disabled={busy} onChange={e=>{setSearchId(e.target.value);setFoundIndex(-1);setTargetRow(null);}}/></label>
    <p>Search stays in this browser and checks only the displayed rows. Spaces and letter case matter; pasted line breaks may be normalized. Finding a row does not change report downloads.</p>
    <div className="protected-actions"><button className="button secondary" onClick={nextFound} disabled={busy||!found.length}>{foundIndex<0?'Find first matching row':'Find next matching row'}</button></div>
    {searchId.length>0&&<p aria-live="polite">{found.length?`${found.length.toLocaleString()} matching ${found.length===1?'row':'rows'} in this view${foundIndex>=0?`; showing ${foundIndex+1} of ${found.length.toLocaleString()}`:''}.`:'No matching rows in this view.'}</p>}
    {filter!=='all'&&<><p>Filtered reports are partial: they include all {statusShown.length.toLocaleString()} rows in this status across every page, including rows hidden by the repeated-ID option, and omit the other reviewed rows. Results remain advisory and may have changed.</p><div className="protected-actions"><button className="button secondary" disabled={busy||!statusShown.length} onClick={()=>downloadReport('json',filter)}>Download filtered review JSON</button><button className="button secondary" disabled={busy||!statusShown.length} onClick={()=>downloadReport('csv',filter)}>Download filtered review CSV</button></div></>}
    {shown.length?<><div className="bulk-preview-scroll"><table><thead><tr><th>CSV row</th><th>Original ID</th><th>Result</th></tr></thead><tbody>{shown.slice(page*100,(page+1)*100).map((row,i)=><tr key={page*100+i} ref={row.row===targetRow?targetRef:null} tabIndex={row.row===targetRow?-1:undefined} aria-current={row.row===targetRow?'true':undefined} style={row.row===targetRow?{outline:'2px solid var(--accent,#34d399)',outlineOffset:'-2px'}:undefined}><td>{row.row}</td><td style={{whiteSpace:'pre-wrap'}}>{row.sourceId}</td><td>{row.status==='possible_match'?'Possible match':'No visible match'}</td></tr>)}</tbody></table></div>
    <div className="protected-actions"><button className="button secondary" onClick={()=>turnPage(-1)} disabled={page===0}>Previous results</button><span>Page {page+1} of {pages}</span><button className="button secondary" onClick={()=>turnPage(1)} disabled={page+1>=pages}>Next results</button></div></>:<p>No rows match this filter.</p>}
   </div>}
  </>}{error&&<p role="alert">{error}</p>}
 </section>;
}
