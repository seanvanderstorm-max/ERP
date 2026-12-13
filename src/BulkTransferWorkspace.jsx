import React,{useEffect,useMemo,useRef,useState} from 'react';
import {Download,Upload,FileSpreadsheet} from 'lucide-react';
import {assertCrosswalkTargets,bulkFields,bulkValidationReport,chunkMappedBulkRows,encodeBulkCsv,mapBulkRows,mapBulkSourceIds,parseBulkCsv} from './lib/bulk-csv.mjs';
import {createBulkMappingPreset,MAPPING_PRESET_MAX_BYTES,readBulkMappingPreset} from './lib/bulk-mapping-preset.mjs';
import PropertyRelationshipReview from './PropertyRelationshipReview.jsx';
import JobRelationshipReview from './JobRelationshipReview.jsx';
import PropertyCrosswalkImport from './PropertyCrosswalkImport.jsx';
import PropertyMultiBatchImport from './PropertyMultiBatchImport.jsx';
import JobMultiBatchImport from './JobMultiBatchImport.jsx';
import JobCrosswalkImport from './JobCrosswalkImport.jsx';
import ImportOverlapReview from './ImportOverlapReview.jsx';
import ReceiptOverlapReview from './ReceiptOverlapReview.jsx';

const labels={customers:'Customers',properties:'Properties',jobs:'Jobs'};
const exportFields={customers:['id','displayName'],properties:['id','customerId','addressLine1','city','stateCode','postalCode'],jobs:['id','branchId','customerId','propertyId','number','name','state']};
const MAX_BYTES=5*1024*1024;
const say=e=>e?.message||'The request could not be completed.';
function download(name,content,type){const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function sha256(bytes){const digest=await crypto.subtle.digest('SHA-256',bytes);return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');}

export default function BulkTransferWorkspace({api,ctx,onFailure}){
 const [kind,setKind]=useState('customers'),[source,setSource]=useState(null),[mapping,setMapping]=useState({}),[captureIds,setCaptureIds]=useState(false),[sourceIdColumn,setSourceIdColumn]=useState(''),[reviewed,setReviewed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState(null),[progress,setProgress]=useState({chunks:0,rows:0,replayed:0}),[exporting,setExporting]=useState(false),[exportRows,setExportRows]=useState(0),[tenantExportState,setTenantExportState]=useState('loading'),[relationship,setRelationship]=useState(null),[checkingRelationships,setCheckingRelationships]=useState(false);
 const live=useRef(true),generation=useRef(0),pending=useRef(null),operation=useRef(false);useEffect(()=>{live.current=true;return()=>{live.current=false;generation.current++;};},[]);
 useEffect(()=>{let current=true;setTenantExportState('loading');api.tenantEntitlements().then(data=>{if(current)setTenantExportState(data.features?.find(feature=>feature.code==='tenant.export')?.state??'unavailable');}).catch(()=>{if(current)setTenantExportState('unavailable');});return()=>{current=false;};},[api,ctx.subject,ctx.tenantId,ctx.entityId]);
 const fields=bulkFields[kind],canRead=ctx.grants.includes(kind+':read'),canCreate=canRead&&ctx.grants.includes(kind+':create');
 const canCheckRelationships=canCreate&&['properties','jobs'].includes(kind)&&ctx.branchIds.length>0&&ctx.grants.includes('customers:read')&&(kind!=='jobs'||ctx.grants.includes('properties:read'));
 const preview=useMemo(()=>{if(!source)return null;try{return mapBulkRows(kind,source,mapping);}catch(e){return {rows:[],errors:[],problem:say(e)};}},[kind,source,mapping]);
 const sourceIds=useMemo(()=>{if(!source||!captureIds)return null;try{return mapBulkSourceIds(source,sourceIdColumn);}catch(e){return {ids:[],errors:[],problem:say(e)};}},[source,captureIds,sourceIdColumn]);
 const chunkPlan=useMemo(()=>{if(!captureIds||!source||!preview||preview.problem||preview.errors.length||!sourceIds||sourceIds.problem||sourceIds.errors.length)return null;try{return {chunks:chunkMappedBulkRows(kind,source.fileSha256,preview.rows,sourceIds.ids)};}catch(e){return {problem:say(e)};}},[captureIds,kind,source,preview,sourceIds]);
 useEffect(()=>{setRelationship(null);},[kind,source,mapping]);
 function reset(){generation.current++;pending.current=null;setSource(null);setMapping({});setCaptureIds(false);setSourceIdColumn('');setReviewed(false);setRelationship(null);setError('');setResult(null);setProgress({chunks:0,rows:0,replayed:0});setExportRows(0);}
 function changeKind(e){if(operation.current)return;reset();setKind(e.target.value);}
 async function choose(e){const file=e.target.files?.[0];e.target.value='';if(!file||operation.current)return;operation.current=true;reset();
  if(file.size<1||file.size>MAX_BYTES){operation.current=false;setError('Choose a UTF-8 CSV no larger than 5 MiB.');return;}
  const turn=++generation.current;setBusy(true);
  try{const bytes=await file.arrayBuffer(),text=new TextDecoder('utf-8',{fatal:true}).decode(bytes),parsed=parseBulkCsv(text),fileSha256=await sha256(bytes);if(!live.current||turn!==generation.current)return;
   if(!parsed.rows.length)throw new Error('The CSV has no data rows.');
   const chosen=Object.fromEntries(fields.map(f=>[f.key,parsed.headers.includes(f.key)?parsed.headers.indexOf(f.key):'']));setMapping(chosen);setSource({...parsed,fileSha256,name:file.name});
  }catch(e){if(live.current&&turn===generation.current)setError('Could not read this CSV. Check its UTF-8 encoding, header, row widths and 10,000-row limit.');}
  finally{operation.current=false;if(live.current&&turn===generation.current)setBusy(false);}
 }
 function changeMap(key,value){if(operation.current)return;setMapping(old=>({...old,[key]:value===''?'':Number(value)}));setReviewed(false);setRelationship(null);setError('');}
 function template(){const columns=fields.map(f=>f.key);download(`roofus-${kind}-template.csv`,encodeBulkCsv(columns,[]),'text/csv;charset=utf-8');}
 function saveMapping(){if(operation.current||locked||!source)return;try{const text=createBulkMappingPreset(kind,source.headers,mapping,captureIds,sourceIdColumn);download(`roofus-${kind}-column-mapping.json`,text,'application/json;charset=utf-8');setError('');}catch(e){setError(say(e));}}
 async function loadMapping(e){const file=e.target.files?.[0];e.target.value='';if(!file||operation.current||locked||!source)return;
  if(file.size<1||file.size>MAPPING_PRESET_MAX_BYTES){setError('Choose a mapping preset JSON no larger than 256 KiB.');return;}
  operation.current=true;const turn=++generation.current,expectedKind=kind,expectedHeaders=source.headers;setBusy(true);setError('');
  try{const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()),value=JSON.parse(text),next=readBulkMappingPreset(value,expectedKind,expectedHeaders);
   if(!live.current||turn!==generation.current)return;setMapping(next.mapping);setCaptureIds(next.captureIds);setSourceIdColumn(next.sourceIdColumn);setReviewed(false);setRelationship(null);
  }catch{if(live.current&&turn===generation.current)setError('The mapping preset is invalid or does not match this record type and CSV header.');}
  finally{operation.current=false;if(live.current&&turn===generation.current)setBusy(false);}
 }
 async function exportData(format){if(operation.current)return;operation.current=true;setExporting(true);setExportRows(0);setError('');const turn=++generation.current;
  try{const identity=await api.session();const scope=x=>JSON.stringify([x.subject,x.tenantId,x.entityId,[...x.branchIds].sort(),[...x.grants].sort()]);if(scope(identity)!==scope(ctx)||!identity.grants.includes(kind+':read'))throw new Error('Your access changed. Refresh the workspace.');if(!['not_configured','enabled'].includes(tenantExportState))throw new Error('Tenant data export is not enabled for this workspace.');let fingerprint;
   const records=await api.tenantDataExport(kind,{expectedScope:identity,onProgress:setExportRows,onComplete:value=>{fingerprint=value;}});await api.recheckCatalogs({expectedScope:identity,fingerprints:{[kind]:fingerprint}});
   if(!live.current||turn!==generation.current)return;
   if(format==='json')download(`roofus-${kind}-snapshot.json`,JSON.stringify({format:'roofus-record-snapshot-v1',kind,exportedAt:new Date().toISOString(),records},null,2)+'\n','application/json;charset=utf-8');
   else{const columns=exportFields[kind],values=records.map(r=>columns.map(key=>String(r[key]??'')));download(`roofus-${kind}.csv`,encodeBulkCsv(columns,values),'text/csv;charset=utf-8');}
  }catch(e){if(live.current&&turn===generation.current){setError(say(e));onFailure(e);}}
  finally{operation.current=false;if(live.current&&turn===generation.current)setExporting(false);}
 }
 async function run(){if(operation.current||!source||!preview||preview.problem||preview.errors.length||!preview.rows.length||captureIds&&(!sourceIds||sourceIds.problem||sourceIds.errors.length||!chunkPlan||chunkPlan.problem)||!reviewed||busy)return;operation.current=true;
  const turn=++generation.current;setBusy(true);setError('');setResult(null);setRelationship(null);
  const rows=preview.rows,chunks=captureIds?chunkPlan.chunks:Array.from({length:Math.ceil(rows.length/100)},(_,index)=>rows.slice(index*100,index*100+100)),start=pending.current?.next??0;let confirmed=pending.current?.rows??0,replayed=pending.current?.replayed??0,mappings=pending.current?.mappings??[];
  try{const send=await api.beginBulkImport(ctx,{mapped:captureIds});for(let index=start;index<chunks.length;index++){
    if(!live.current||turn!==generation.current)return;
    const submitted=chunks[index];pending.current={next:index,rows:confirmed,replayed,mappings};const out=await send(kind,source.fileSha256,index,submitted);
    if(!live.current||turn!==generation.current)return;
    if(captureIds){const targets=new Set(mappings.map(item=>item.destinationId.toLowerCase()));if(out.mappings.some(item=>targets.has(item.destinationId.toLowerCase())))throw new Error('The import crosswalk could not be verified. Retry the same file.');mappings=[...mappings,...out.mappings];}
    confirmed+=out.accepted;if(out.replayed)replayed+=out.accepted;pending.current={next:index+1,rows:confirmed,replayed,mappings};setProgress({chunks:index+1,rows:confirmed,replayed});
   }
   if(live.current&&turn===generation.current){pending.current=null;setResult({rows:confirmed,replayed,mappings:captureIds?mappings:null});}
  }catch(e){if(live.current&&turn===generation.current){setError(`${say(e)} Earlier confirmed batches remain saved. Retry the same file and column choices to safely resume.`);onFailure(e);}}
  finally{operation.current=false;if(live.current&&turn===generation.current)setBusy(false);}
 }
 async function downloadCrosswalk(){if(operation.current||!result?.mappings||result.mappings.length!==result.rows)return;operation.current=true;setExporting(true);setError('');const turn=++generation.current;
  try{const identity=await api.session(),scope=x=>JSON.stringify([x.subject,x.tenantId,x.entityId,[...x.branchIds].sort(),[...x.grants].sort()]);if(scope(identity)!==scope(ctx)||!identity.grants.includes(kind+':read')||!identity.grants.includes(kind+':create'))throw new Error('Your access changed. Refresh the workspace.');let fingerprint;
   const records=await api.list(kind,{expectedScope:identity,onComplete:value=>{fingerprint=value;}});assertCrosswalkTargets(kind,result.mappings,records);await api.recheckCatalogs({expectedScope:identity,fingerprints:{[kind]:fingerprint}});
   if(!live.current||turn!==generation.current)return;download(`roofus-${kind}-source-crosswalk.json`,JSON.stringify({format:'roofus-source-crosswalk-v1',kind,fileSha256:source.fileSha256,tenantId:ctx.tenantId,entityId:ctx.entityId,mappings:result.mappings},null,2)+'\n','application/json;charset=utf-8');
  }catch(e){if(live.current&&turn===generation.current){setError(say(e));onFailure(e);}}
  finally{operation.current=false;if(live.current&&turn===generation.current)setExporting(false);}
 }
 async function checkRelationships(){
  if(operation.current||locked||!canCheckRelationships||!preview||preview.problem||preview.errors.length||!preview.rows.length)return;
  operation.current=true;const turn=++generation.current;setBusy(true);setCheckingRelationships(true);setError('');setRelationship(null);
  try{
   const references=preview.rows.map(row=>kind==='properties'?{customerId:row.customerId}:{branchId:row.branchId,customerId:row.customerId,propertyId:row.propertyId});
   const request=await api.beginBulkRelationshipReview(ctx,kind),unavailable=[];
   for(let offset=0;offset<references.length;offset+=500){
    if(!live.current||turn!==generation.current)return;
    const answers=await request.send(references.slice(offset,offset+500));
    if(!live.current||turn!==generation.current)return;
    answers.forEach((answer,index)=>{if(answer.status==='unavailable')unavailable.push(offset+index+1);});
   }
   await request.finish();if(!live.current||turn!==generation.current)return;
   setRelationship({total:references.length,unavailable});
  }catch(e){if(live.current&&turn===generation.current){setError(say(e));onFailure?.(e);}}
  finally{operation.current=false;if(live.current&&turn===generation.current){setBusy(false);setCheckingRelationships(false);}}
 }
 const active=!!pending.current||progress.chunks>0||!!result,locked=busy||exporting||active;
 const fieldIssues=preview?.errors??[],idIssues=captureIds?(sourceIds?.errors??[]):[],issueCount=fieldIssues.length+idIssues.length;
 function downloadIssues(){if(operation.current||locked||!source||!issueCount)return;download(`roofus-${kind}-local-validation-issues.csv`,bulkValidationReport(fieldIssues,idIssues),'text/csv;charset=utf-8');}
 return <div className="bulk-transfer">
  <section className="card padded"><div className="section-head"><div><h2>Import &amp; export</h2><p>Move customer, property and job records using CSV files.</p></div><FileSpreadsheet aria-hidden="true"/></div>
   <label><span className="protected-label">Record type</span><select aria-label="Record type" value={kind} onChange={changeKind} disabled={locked}>{Object.keys(labels).map(x=><option key={x} value={x}>{labels[x]}</option>)}</select></label>
  </section>
  <section className="card padded"><h2>Export {labels[kind].toLowerCase()}</h2><p>Export the records available to your current access. Every page is checked against current workspace and branch access and recorded in the export audit. The CSV is made safer for spreadsheets by adding an apostrophe to values that could be interpreted as formulas; use JSON when exact original values matter.</p>
   {canRead?<div className="protected-actions"><button className="button secondary" onClick={()=>exportData('csv')} disabled={busy||exporting||tenantExportState==='loading'||tenantExportState==='unavailable'||!['not_configured','enabled'].includes(tenantExportState)}><Download size={15}/>Download spreadsheet CSV</button><button className="button secondary" onClick={()=>exportData('json')} disabled={busy||exporting||tenantExportState==='loading'||tenantExportState==='unavailable'||!['not_configured','enabled'].includes(tenantExportState)}><Download size={15}/>Download exact JSON</button></div>:<p>Your access does not permit exporting this record type.</p>}
   {canRead&&tenantExportState==='loading'&&<p role="status">Checking tenant export access…</p>}{canRead&&['disabled','expired','scheduled'].includes(tenantExportState)&&<p role="status">Tenant data export is not enabled for this workspace.</p>}{canRead&&tenantExportState==='unavailable'&&<p role="alert">Tenant export access could not be verified. Refresh the workspace and try again.</p>}{exporting&&<p role="status">Preparing {exportRows.toLocaleString()} {labels[kind].toLowerCase()}…</p>}
   <p>JSON preserves the retrieved records for review; this import tool accepts CSV only. Importing an export creates new records, so avoid importing it back into the same workspace unless you intend to create copies.</p>
  </section>
  <section className="card padded"><h2>Import {labels[kind].toLowerCase()}</h2>{canCreate?<>
   <p>Imports create new records. They do not automatically match or merge existing records. Properties and jobs must reference existing RoofUs IDs; import customers first, then properties, then jobs. When moving between workspaces, replace customer, property, and branch IDs with IDs that already exist in the destination; this tool does not remap relationships.</p>
   <p>Files can contain up to 10,000 rows and must be UTF-8 CSV under 5 MiB. Batches of up to 100 rows save independently. Retrying the exact same file and column choices safely resumes; changing the file or row order can create duplicates.</p>
   {kind==='jobs'&&<p>Imported jobs are created as drafts. Existing ready or archived jobs cannot be recreated in those states through this import.</p>}
   <div className="protected-actions"><button className="button secondary" onClick={template} disabled={busy||exporting}>Download CSV template</button><label className="button secondary"><Upload size={15}/>Choose CSV<input type="file" accept=".csv,text/csv" aria-label="Choose CSV file" onChange={choose} disabled={locked} className="bulk-file-input"/></label></div>
   {source&&<><h3>Match columns</h3><p>{source.name} · {source.rows.length.toLocaleString()} data rows. Only the selected columns will be imported. Leading and trailing spaces are removed from record fields.</p>
    <p>Reuse column choices with a mapping preset. The JSON includes CSV header names and selected columns, so store it appropriately. It contains no data rows. A preset applies only to the same record type and exact ordered headers; you must review the import again.</p><div className="protected-actions"><button className="button secondary" onClick={saveMapping} disabled={locked}>Download column mapping preset</button><label className="button secondary">Choose mapping preset<input type="file" accept=".json,application/json" aria-label="Choose mapping preset" onChange={loadMapping} disabled={locked} className="bulk-file-input"/></label></div>
    <label className="crm-check"><input type="checkbox" checked={captureIds} disabled={locked} onChange={e=>{if(operation.current)return;setCaptureIds(e.target.checked);setSourceIdColumn(source.headers.includes('sourceId')?source.headers.indexOf('sourceId'):'');setReviewed(false);setError('');}}/>Save a source-to-RoofUs ID crosswalk for this import</label>
    {captureIds&&<><p>Choose each record's unique original ID. IDs are kept exactly as supplied, including spaces and leading zeros. This creates a sensitive JSON crosswalk after every batch succeeds; it does not automatically link relationships or verify the original data is complete. Save the file privately. Earlier imports without ID capture cannot produce a crosswalk.</p><label><span className="protected-label">Original source ID</span><select aria-label="Column for original source ID" value={sourceIdColumn} disabled={locked} onChange={e=>{if(operation.current)return;setSourceIdColumn(e.target.value===''?'':Number(e.target.value));setReviewed(false);setError('');}}><option value="">Choose column</option>{source.headers.map((h,i)=><option value={i} key={i}>{h}</option>)}</select></label>
    {sourceIds?.problem?<p role="alert">{sourceIds.problem}</p>:sourceIds?.errors.length>0&&<div role="alert"><p>{sourceIds.errors.length.toLocaleString()} source IDs need correction in your CSV.</p><ul>{sourceIds.errors.slice(0,10).map((x,i)=><li key={i}>Data row {x.row-1}: {x.message}</li>)}</ul></div>}</>}
    <div className="bulk-mapping">{fields.map(f=><label key={f.key}><span className="protected-label">{f.label}</span><select aria-label={'Column for '+f.label} value={mapping[f.key]??''} onChange={e=>changeMap(f.key,e.target.value)} disabled={locked}><option value="">{f.optional?'Use default':'Choose column'}</option>{source.headers.map((h,i)=><option value={i} key={i}>{h}</option>)}</select></label>)}</div>
    {issueCount>0&&<div><p>Download all {issueCount.toLocaleString()} locally detected row issues. Data record numbers start at 1 after the header; quoted line breaks do not count as new records. The report contains issue descriptions, not uploaded values. It covers only checks currently available from your column choices; the server checks relationships and access during import.</p><button className="button secondary" onClick={downloadIssues} disabled={locked}>Download local validation issues CSV</button></div>}
    {preview?.problem?<p role="alert">{preview.problem}</p>:preview?.errors.length?<div role="alert"><p>{preview.errors.length.toLocaleString()} fields need correction in your CSV.</p><ul>{preview.errors.slice(0,10).map((x,i)=><li key={i}>Data row {x.row-1}: {x.message}</li>)}</ul></div>:preview&&<><p>Basic format checks passed for {preview.rows.length.toLocaleString()} rows. The server checks relationships and current access when each batch is saved.</p>{['properties','jobs'].includes(kind)&&<><p>Optionally check destination relationships before importing. Only referenced RoofUs IDs are sent. The check runs in separate batches and access or records can change during or after it; passing does not guarantee import success. Missing, inaccessible, inactive or mismatched relationships are reported together.</p>{canCheckRelationships?<button className="button secondary" onClick={checkRelationships} disabled={locked}>{checkingRelationships?'Checking relationships…':'Check destination relationships'}</button>:<p>Your current access does not permit this relationship check.</p>}{relationship&&<div role="status"><p>Checked {relationship.total.toLocaleString()} rows: {(relationship.total-relationship.unavailable.length).toLocaleString()} currently available; {relationship.unavailable.length.toLocaleString()} need attention. This is advisory and may have changed.</p>{relationship.unavailable.length>0&&<><p>Review data {relationship.unavailable.length===1?'row':'rows'}: {relationship.unavailable.slice(0,10).join(', ')}{relationship.unavailable.length>10?' and more':''}.</p></>}</div>}</>}{chunkPlan?.problem&&<p role="alert">{chunkPlan.problem}</p>}<div className="bulk-preview-scroll"><table><thead><tr>{captureIds&&<th>Original source ID</th>}{fields.map(f=><th key={f.key}>{f.label}</th>)}</tr></thead><tbody>{preview.rows.slice(0,10).map((r,i)=><tr key={i}>{captureIds&&<td style={{whiteSpace:'pre-wrap'}}>{sourceIds?.ids?.[i]??'—'}</td>}{fields.map(f=><td key={f.key}>{r[f.key]??(f.key==='state'?'draft':'—')}</td>)}</tr>)}</tbody></table></div>{preview.rows.length>10&&<p>Showing the first 10 rows of the preview.</p>}
     <label className="crm-check"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)} disabled={busy||!!result}/>I reviewed the column choices and understand that new records will be created.</label>
     <div className="protected-actions"><button className="button primary" onClick={run} disabled={!reviewed||busy||exporting||!!result||captureIds&&(!sourceIds||!!sourceIds.problem||sourceIds.errors.length>0||!chunkPlan||!!chunkPlan.problem)}>{busy&&!checkingRelationships?'Importing…':active?'Resume import':'Import reviewed records'}</button>{active&&<button className="button secondary" onClick={reset} disabled={busy}>Start another import</button>}</div>
     {progress.rows>0&&<p role="status">Confirmed {progress.rows.toLocaleString()} of {preview.rows.length.toLocaleString()} rows{progress.replayed?` (${progress.replayed.toLocaleString()} previously saved)`:''}.</p>}
     {result&&<><p role="status">Import complete. Refresh the workspace to see the current records.</p>{result.mappings&&<div><p>This crosswalk contains private record IDs. Download it now and store it securely. If you close this screen, reselect the exact file and choices to recover it using safe batch retries.</p><button className="button secondary" onClick={downloadCrosswalk} disabled={busy||exporting}>Download exact source crosswalk JSON</button></div>}</>}
    </>}
   </>}
  </>:<p>Your access does not permit creating and reading this record type.</p>}</section>
  {error&&<div role="alert" className="protected-notice is-error">{error}</div>}
  <PropertyRelationshipReview key={JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants])} {...{api,ctx,onFailure}}/>
  <PropertyCrosswalkImport key={JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants])} {...{api,ctx,onFailure}}/>
  <PropertyMultiBatchImport key={JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants])} {...{api,ctx,onFailure}}/>
  <JobRelationshipReview key={JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants])} {...{api,ctx,onFailure}}/>
  <JobCrosswalkImport key={JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants])} {...{api,ctx,onFailure}}/>
  <JobMultiBatchImport key={JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants])} {...{api,ctx,onFailure}}/>
  <ImportOverlapReview key={JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants])} {...{api,ctx,onFailure}}/>
  <ReceiptOverlapReview key={JSON.stringify([ctx.subject,ctx.tenantId,ctx.entityId,ctx.branchIds,ctx.grants])} {...{api,ctx,onFailure}}/>
 </div>;
}
