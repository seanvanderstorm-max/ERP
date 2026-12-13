// Bounded CSV processing for operator-reviewed transfers. Values remain text.
const invalid=()=>new Error('This CSV could not be read. Check its headers and formatting.');
export function parseBulkCsv(input,{maxRows=10000,maxColumns=128,maxField=65536}={}){
 if(typeof input!=='string'||input.includes('\0')||!Number.isSafeInteger(maxRows)||maxRows<1)throw invalid();
 const text=input.startsWith('\ufeff')?input.slice(1):input;let state='start',field='',fields=[],headers=null;const rows=[];
 const append=c=>{field+=c;if(field.length>maxField)throw invalid();};
 function endField(){fields.push(field);if(fields.length>maxColumns)throw invalid();field='';state='start';}
 function endRow(){endField();if(headers===null){if(fields.some(x=>!x.trim())||new Set(fields).size!==fields.length)throw invalid();headers=fields;}
  else{if(fields.length!==headers.length||rows.length>=maxRows)throw invalid();rows.push(fields);}fields=[];}
 for(let i=0;i<text.length;i++){
  const c=text[i];if(state==='quoted'){if(c==='"'){if(text[i+1]==='"'){append('"');i++;}else state='closed';}else append(c);continue;}
  if(state==='closed'&&c!==','&&c!=='\r'&&c!=='\n')throw invalid();
  if(c===','){endField();continue;}
  if(c==='\r'||c==='\n'){if(c==='\r'){if(text[i+1]!=='\n')throw invalid();i++;}endRow();continue;}
  if(c==='"'){if(state!=='start')throw invalid();state='quoted';continue;}
  if(state==='closed')throw invalid();state='plain';append(c);
 }
 if(state==='quoted')throw invalid();if(state!=='start'||fields.length||field.length)endRow();if(headers===null)throw invalid();return {headers,rows};
}
function safeCell(value){
 if(typeof value!=='string'||value.includes('\0'))throw invalid();
 // CSV quoting does not prevent formula execution by spreadsheet programs.
 const s=/^(?:[\s\u200b\ufeff]*[=+\-@]|[\t\r\n])/.test(value)?"'"+value:value;
 return /[",\r\n]/.test(s)?'"'+s.replaceAll('"','""')+'"':s;
}
export function encodeBulkCsv(headers,rows){
 if(!Array.isArray(headers)||!headers.length||!Array.isArray(rows)||rows.some(row=>!Array.isArray(row)||row.length!==headers.length))throw invalid();
 return [headers,...rows].map(row=>row.map(safeCell).join(',')).join('\r\n')+'\r\n';
}

export const bulkFields={
 customers:[{key:'displayName',label:'Customer name',max:200}],
 properties:[{key:'customerId',label:'Customer ID',uuid:true},{key:'addressLine1',label:'Street address',max:250},{key:'city',label:'City',max:120},{key:'stateCode',label:'State code',max:2},{key:'postalCode',label:'ZIP code',max:20}],
 jobs:[{key:'branchId',label:'Branch ID',uuid:true},{key:'customerId',label:'Customer ID',uuid:true},{key:'propertyId',label:'Property ID',uuid:true},{key:'number',label:'Job number',max:64},{key:'name',label:'Job name',max:200},{key:'state',label:'Job state (draft only; optional)',optional:true,max:20}]
};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function mapBulkRows(kindName,source,mapping){
 const fields=bulkFields[kindName];if(!fields||!source||!Array.isArray(source.headers)||!Array.isArray(source.rows)||!source.rows.length)throw new Error('Choose a CSV containing at least one data row.');
 const used=new Set();for(const f of fields){const index=mapping[f.key];if(index===''||index===undefined){if(!f.optional)throw new Error('Choose a column for '+f.label+'.');continue;}
  if(!Number.isInteger(index)||index<0||index>=source.headers.length||used.has(index))throw new Error('Choose a different CSV column for each field.');used.add(index);}
 const errors=[],rows=source.rows.map((row,index)=>{
  const result={};for(const f of fields){const col=mapping[f.key];if(col===''||col===undefined)continue;const value=row[col]?.trim();
   if(!value){if(!f.optional)errors.push({row:index+2,message:f.label+' is required.'});continue;}
   if(f.max&&value.length>f.max||f.uuid&&!uuid.test(value)||f.key==='stateCode'&&!/^[A-Z]{2}$/.test(value)||f.key==='state'&&value!=='draft')errors.push({row:index+2,message:f.label+' has an invalid value.'});
   result[f.key]=f.uuid?value.toLowerCase():value;
  }return result;
 });return {rows,errors};
}

// Source identities are opaque: preserve every character and reject duplicates
// across the entire file before any batch is submitted.
export function mapBulkSourceIds(source,column){
 if(!source||!Array.isArray(source.headers)||!Array.isArray(source.rows)||!source.rows.length||!Number.isInteger(column)||column<0||column>=source.headers.length)throw new Error('Choose the source ID column.');
 const seen=new Set(),errors=[],ids=source.rows.map((row,index)=>{
  const value=row[column];
  if(typeof value!=='string'||!value.trim()||value.length>512||value.includes('\0')||!value.isWellFormed()){errors.push({row:index+2,message:'Source ID is blank or invalid.'});return value;}
  if(seen.has(value))errors.push({row:index+2,message:'Source ID is repeated in this file.'});
  seen.add(value);return value;
 });return {ids,errors};
}

// Row numbers are logical CSV data-record numbers (not physical lines, since
// a quoted field may contain line breaks). Never include uploaded values.
export function bulkValidationReport(fieldErrors=[],sourceIdErrors=[]){
 if(!Array.isArray(fieldErrors)||!Array.isArray(sourceIdErrors))throw new Error('The validation report could not be prepared.');
 const collect=(items,category)=>items.map(item=>{
  if(!Number.isSafeInteger(item?.row)||item.row<2||typeof item.message!=='string'||!item.message||item.message.includes('\0'))throw new Error('The validation report could not be prepared.');
  return {row:item.row,category,message:item.message};
 });
 const errors=[...collect(fieldErrors,'Mapped field'),...collect(sourceIdErrors,'Original ID')].sort((a,b)=>a.row-b.row);
 if(!errors.length)throw new Error('There are no row validation issues to export.');
 return encodeBulkCsv(['data_record_number','check','issue'],errors.map(error=>[String(error.row-1),error.category,error.message]));
}

// Keep mapped request bodies below the server's limit, deterministically. A
// replay or a reselected file must produce exactly the same batch boundaries.
export function chunkMappedBulkRows(kind,fileSha256,records,sourceIds,maxBytes=200*1024){
 if(!['customers','properties','jobs'].includes(kind)||typeof fileSha256!=='string'||!/^[a-f0-9]{64}$/.test(fileSha256)||!Array.isArray(records)||!Array.isArray(sourceIds)||!records.length||records.length!==sourceIds.length||!Number.isSafeInteger(maxBytes)||maxBytes<1)throw new Error('The import batches could not be prepared.');
 const encoder=new TextEncoder(),chunks=[];let chunk=[],bytes=0;
 const base=index=>encoder.encode(JSON.stringify({kind,fileSha256,chunkIndex:index,rows:[]})).length;
 for(let i=0;i<records.length;i++){
  const item={sourceId:sourceIds[i],record:records[i]},itemBytes=encoder.encode(JSON.stringify(item)).length;
  if(!chunk.length)bytes=base(chunks.length);
  if(chunk.length===100||bytes+itemBytes+(chunk.length?1:0)>maxBytes){if(!chunk.length)throw new Error('A row is too large to import.');chunks.push(chunk);chunk=[];bytes=base(chunks.length);}
  if(bytes+itemBytes>maxBytes)throw new Error('A row is too large to import.');
  bytes+=itemBytes+(chunk.length?1:0);chunk.push(item);
 }
 if(chunk.length)chunks.push(chunk);return chunks;
}

// Verify every target still belongs to the current scoped catalog and has not
// become unavailable; caller must also recheck the catalog fingerprint.
export function assertCrosswalkTargets(kind,mappings,records){
 if(!['customers','properties','jobs'].includes(kind)||!Array.isArray(mappings)||!mappings.length||!Array.isArray(records))throw new Error('The crosswalk could not be verified.');
 const byId=new Map(records.map(record=>[typeof record?.id==='string'?record.id.toLowerCase():'',record]));
 for(const item of mappings){const record=typeof item?.destinationId==='string'?byId.get(item.destinationId.toLowerCase()):null;
  if(!record||kind==='customers'&&record.disabledAt!==null||kind==='jobs'&&!['draft','ready'].includes(record.state))throw new Error('An imported record is no longer available. Refresh the workspace and retry the same file.');
 }
}
