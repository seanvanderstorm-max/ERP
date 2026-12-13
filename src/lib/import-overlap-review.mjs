// Read-only comparison of operator-selected files. No imports or network calls.
const MAX_BYTES=5*1024*1024,MAX_ROWS=10000,MAX_FILES=20,MAX_MAPPINGS=100000;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>object(x)&&Object.keys(x).sort().join('|')===[...keys].sort().join('|');
const validUuid=x=>typeof x==='string'&&uuid.test(x);
const validSource=x=>typeof x==='string'&&!!x.trim()&&x.length<=512&&!x.includes('\0')&&x.isWellFormed();
const bad=()=>{throw new Error('A selected crosswalk could not be verified.');};

// JSON.parse accepts duplicate object keys, including equivalent escaped keys.
function uniqueJson(text){
 const parsed=JSON.parse(text);let i=0;
 const ws=()=>{while(i<text.length&&/[\x20\x09\x0a\x0d]/.test(text[i]))i++;};
 const str=()=>{const start=i++;while(i<text.length){if(text[i]==='\\'){i+=2;continue;}if(text[i++]==='"')return JSON.parse(text.slice(start,i));}return bad();};
 function value(depth){if(depth>64)return bad();ws();
  if(text[i]==='{'){i++;const seen=new Set();ws();if(text[i]==='}'){i++;return;}for(;;){ws();const key=str();if(seen.has(key))return bad();seen.add(key);ws();i++;value(depth+1);ws();if(text[i++]==='}')return;}}
  if(text[i]==='['){i++;ws();if(text[i]===']'){i++;return;}for(;;){value(depth+1);ws();if(text[i++]===']')return;}}
  if(text[i]==='"'){str();return;}while(i<text.length&&!/[\x20\x09\x0a\x0d,\]}]/.test(text[i]))i++;
 }
 value(0);return parsed;
}

/** Parse one editable P7K/N/O crosswalk for the current company and kind. */
export function parseOverlapCrosswalk(bytes,scope,kind){
 try{
  if(!['customers','properties','jobs'].includes(kind)||!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>MAX_BYTES||!object(scope)||!validUuid(scope.tenantId)||!validUuid(scope.entityId))return bad();
  const input=uniqueJson(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(!exact(input,['format','kind','fileSha256','tenantId','entityId','mappings'])||input.format!=='roofus-source-crosswalk-v1'||input.kind!==kind||typeof input.fileSha256!=='string'||!/^[a-f0-9]{64}$/.test(input.fileSha256)||!validUuid(input.tenantId)||!validUuid(input.entityId)||input.tenantId.toLowerCase()!==scope.tenantId.toLowerCase()||input.entityId.toLowerCase()!==scope.entityId.toLowerCase()||!Array.isArray(input.mappings)||!input.mappings.length||input.mappings.length>MAX_ROWS)return bad();
  const sources=new Set(),targets=new Set();return input.mappings.map(item=>{
   if(!exact(item,['sourceId','destinationId'])||!validSource(item.sourceId)||!validUuid(item.destinationId))return bad();
   const target=item.destinationId.toLowerCase();if(sources.has(item.sourceId)||targets.has(target))return bad();sources.add(item.sourceId);targets.add(target);return {sourceId:item.sourceId,destinationId:target};
  });
 }catch{return bad();}
}

/** Assemble explicitly selected files, retaining repeats and conflicting targets. */
export function buildOverlapIndex(files){
 if(!Array.isArray(files)||!files.length||files.length>MAX_FILES)throw new Error('Choose between one and 20 crosswalk files.');
 const sources=new Map(),targets=new Map();let total=0;
 for(const file of files){
  if(!Array.isArray(file)||!file.length||file.length>MAX_ROWS||(total+=file.length)>MAX_MAPPINGS)throw new Error('The selected crosswalks exceed the review limit.');
  const fileSources=new Set(),fileTargets=new Set();
  for(const item of file){if(!exact(item,['sourceId','destinationId'])||!validSource(item.sourceId)||!validUuid(item.destinationId))throw new Error('A selected crosswalk could not be verified.');
   const target=item.destinationId.toLowerCase();if(fileSources.has(item.sourceId)||fileTargets.has(target))throw new Error('A selected crosswalk could not be verified.');fileSources.add(item.sourceId);fileTargets.add(target);
   const entry=sources.get(item.sourceId)??{destinations:new Set(),occurrences:0};entry.destinations.add(target);entry.occurrences++;sources.set(item.sourceId,entry);
   const shared=targets.get(target)??new Set();shared.add(item.sourceId);targets.set(target,shared);
  }
 }
 return {sources,targets,fileCount:files.length,totalMappings:total};
}
const states=['invalid_source','duplicate_candidate','no_selected_match','matched','repeated_mapping','conflicting_mapping','shared_target','target_unavailable'];
function summarize(rows,index){const counts=Object.fromEntries(states.map(state=>[state,0]));for(const row of rows){if(!['conflicting_mapping','shared_target'].includes(row.status))counts[row.status]++;if(row.conflictingMapping)counts.conflicting_mapping++;if(row.sharedTarget)counts.shared_target++;if(row.duplicateCandidate)counts.duplicate_candidate++;if(row.unavailableTarget===true)counts.target_unavailable++;}return {rows,counts,totalRows:rows.length,selectedFiles:index.fileCount,selectedMappings:index.totalMappings};}

/** Match exact candidate source IDs; lack of a selected match never proves safety. */
export function resolveImportOverlap(source,column,index){
 if(!object(source)||!Array.isArray(source.headers)||!Array.isArray(source.rows)||!source.rows.length||source.rows.length>MAX_ROWS||!Number.isInteger(column)||column<0||column>=source.headers.length||!object(index)||!(index.sources instanceof Map)||!(index.targets instanceof Map))throw new Error('Choose the original ID column and selected crosswalks.');
 const frequencies=new Map();for(const row of source.rows){const value=Array.isArray(row)?row[column]:null;if(validSource(value))frequencies.set(value,(frequencies.get(value)??0)+1);}
 const rows=source.rows.map((row,i)=>{
  const sourceId=Array.isArray(row)?row[column]:null;
  if(!validSource(sourceId))return {row:i+1,sourceId:null,destinationIds:[],status:'invalid_source',duplicateCandidate:false,conflictingMapping:false,sharedTarget:false,unavailableTarget:null};
  const entry=index.sources.get(sourceId),destinationIds=entry?[...entry.destinations].sort():[];
  const conflictingMapping=destinationIds.length>1,sharedTarget=destinationIds.some(id=>index.targets.get(id)?.size>1);
  let status;if(!entry)status='no_selected_match';else if(conflictingMapping)status='conflicting_mapping';else if(sharedTarget)status='shared_target';else status=entry.occurrences>1?'repeated_mapping':'matched';
  return {row:i+1,sourceId,destinationIds,status,duplicateCandidate:frequencies.get(sourceId)>1,conflictingMapping,sharedTarget,unavailableTarget:null};
 });return summarize(rows,index);
}

/** Recheck match targets in an already-scoped complete catalog; caller must
 * perform a final fingerprint/scope recheck before showing results. */
export function verifyOverlapTargets(result,kind,records,scope){
 if(!['customers','properties','jobs'].includes(kind)||!object(result)||!Array.isArray(result.rows)||!result.rows.length||result.rows.length>MAX_ROWS||!Array.isArray(records)||!object(scope)||!validUuid(scope.tenantId)||!validUuid(scope.entityId)||!Array.isArray(scope.branchIds)||!scope.branchIds.every(validUuid))throw new Error('The workspace targets could not be verified.');
 const branches=new Set(scope.branchIds.map(id=>id.toLowerCase())),catalog=new Map();
 for(const record of records){
  if(!validUuid(record?.id)||!validUuid(record.tenantId)||!validUuid(record.entityId)||record.tenantId.toLowerCase()!==scope.tenantId.toLowerCase()||record.entityId.toLowerCase()!==scope.entityId.toLowerCase())throw new Error('The workspace targets could not be verified.');
  const id=record.id.toLowerCase();if(catalog.has(id))throw new Error('The workspace targets could not be verified.');catalog.set(id,record);
 }
 const rows=result.rows.map(row=>{
  if(!object(row)||!states.includes(row.status)||['duplicate_candidate','target_unavailable'].includes(row.status)||typeof row.duplicateCandidate!=='boolean'||typeof row.conflictingMapping!=='boolean'||typeof row.sharedTarget!=='boolean'||!Array.isArray(row.destinationIds)||!row.destinationIds.every(validUuid))throw new Error('The workspace targets could not be verified.');
  const unavailableTarget=row.destinationIds.length?row.destinationIds.some(target=>{const record=catalog.get(target.toLowerCase());return !record||(kind==='customers'&&record.disabledAt!==null)||(kind==='jobs'&&(!validUuid(record.branchId)||!branches.has(record.branchId.toLowerCase())||!['draft','ready'].includes(record.state)));}):null;
  return {...row,unavailableTarget};
 });return summarize(rows,{fileCount:result.selectedFiles,totalMappings:result.selectedMappings});
}
