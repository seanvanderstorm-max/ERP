// Offline assessment of a single operator-selected report. No network or import.
import {createHash} from 'node:crypto';

const MAX_BYTES=16*1024*1024, MAX_ROWS=100000, MAX_COLUMNS=256, MAX_FIELD=65536;
const bad=()=>Object.assign(new Error('The CSV or its settings could not be safely assessed.'),{code:'CSV_INVENTORY_INVALID'});
const digest=b=>createHash('sha256').update(b).digest('hex');

/** Parse strict RFC-style CSV, retaining exact field text; invoke only with one bounded byte buffer. */
export function assessCsv(bytes,control){
 if(!Buffer.isBuffer(bytes)||bytes.length>MAX_BYTES||!control||typeof control!=='object'||Array.isArray(control)||Object.keys(control).join(',')!=='idColumn'||control.idColumn!==null&&(typeof control.idColumn!=='string'||!control.idColumn.trim()||control.idColumn.length>256||/[\x00-\x1f\x7f]/.test(control.idColumn)))throw bad();
 let text;try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}catch{throw bad();}
 const hasBom=text.startsWith('\ufeff');if(hasBom)text=text.slice(1);if(text.includes('\0'))throw bad();
 let fields=[],field='',state='start',header=null,idIndex=-1,rows=0,missing=0,duplicateRows=0;const ids=new Set(),duplicateIds=new Set();
 const append=c=>{field+=c;if(field.length>MAX_FIELD)throw bad();};
 function endField(){fields.push(field);if(fields.length>MAX_COLUMNS)throw bad();field='';state='start';}
 function endRow(){
  endField();
  if(!header){
   if(fields.some(x=>!x.trim())||new Set(fields).size!==fields.length)throw bad();header=fields;idIndex=control.idColumn===null?-1:header.indexOf(control.idColumn);if(control.idColumn!==null&&idIndex<0)throw bad();
  }else{
   if(fields.length!==header.length||++rows>MAX_ROWS)throw bad();
   if(idIndex>=0){const id=fields[idIndex];if(!id.trim())missing++;else if(ids.has(id)){duplicateRows++;duplicateIds.add(id);}else ids.add(id);}
  }
  fields=[];
 }
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(state==='quoted'){
   if(c==='"'){if(text[i+1]==='"'){append('"');i++;}else state='closed';}else append(c);
   continue;
  }
  if(state==='closed'&&c!==','&&c!=='\r'&&c!=='\n')throw bad();
  if(c===','){endField();continue;}
  if(c==='\r'||c==='\n'){if(c==='\r'){if(text[i+1]!=='\n')throw bad();i++;}endRow();continue;}
  if(c==='"'){if(state!=='start')throw bad();state='quoted';continue;}
  if(state==='closed')throw bad();state='plain';append(c);
 }
 if(state==='quoted')throw bad();
 if(state!=='start'||fields.length||field.length)endRow();
 if(!header)throw bad();
 const hasIds=idIndex>=0;
 return {engine:'jobnimbus-csv-inventory-v1',scope:'single_saved_csv',sourceCompleteness:'unverified',identity:hasIds?'observed_only':'unverified',importAuthorized:false,sourceSha256:digest(bytes),controlSha256:digest(Buffer.from(JSON.stringify({idColumn:control.idColumn}),'utf8')),utf8Bom:hasBom,columns:header.length,rows,uniqueIds:hasIds?ids.size:null,missingIds:hasIds?missing:null,duplicateRows:hasIds?duplicateRows:null,duplicateDistinctIds:hasIds?duplicateIds.size:null,limits:{maxBytes:MAX_BYTES,maxRows:MAX_ROWS,maxColumns:MAX_COLUMNS,maxFieldCharacters:MAX_FIELD}};
}
