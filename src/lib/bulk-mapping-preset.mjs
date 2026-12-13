import {bulkFields} from './bulk-csv.mjs';

export const MAPPING_PRESET_MAX_BYTES=256*1024;
const fail=()=>new Error('The mapping preset is invalid or does not match this record type and CSV header.');
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
const keysEqual=(obj,expected)=>plain(obj)&&Object.keys(obj).length===expected.length&&expected.every(k=>Object.hasOwn(obj,k));

// Presets carry column names, not record values, identities or review approval.
// Strict parsing ensures an uploaded preset cannot invent mappings or hide keys.
export function readBulkMappingPreset(value,kind,headers){
 const fields=bulkFields[kind];
 if(!fields||!Array.isArray(headers)||!headers.length||headers.length>128||headers.some(h=>typeof h!=='string'||!h.trim()||h.length>65536||h.includes('\0'))||new Set(headers).size!==headers.length)throw fail();
 if(!keysEqual(value,['format','kind','headers','mapping','captureIds','sourceIdColumn'])||value.format!=='roofus-bulk-mapping-preset-v1'||value.kind!==kind||!Array.isArray(value.headers)||value.headers.length!==headers.length||value.headers.some((h,i)=>h!==headers[i])||!keysEqual(value.mapping,fields.map(f=>f.key))||typeof value.captureIds!=='boolean')throw fail();
 const used=new Set(),mapping={};
 for(const f of fields){const n=value.mapping[f.key];
  if(n===null&&f.optional){mapping[f.key]='';continue;}
  if(!Number.isInteger(n)||n<0||n>=headers.length||used.has(n))throw fail();
  used.add(n);mapping[f.key]=n;
 }
 if(value.captureIds?(!Number.isInteger(value.sourceIdColumn)||value.sourceIdColumn<0||value.sourceIdColumn>=headers.length):value.sourceIdColumn!==null)throw fail();
 return {mapping,captureIds:value.captureIds,sourceIdColumn:value.captureIds?value.sourceIdColumn:''};
}

export function createBulkMappingPreset(kind,headers,mapping,captureIds,sourceIdColumn){
 const fields=bulkFields[kind];if(!fields||typeof captureIds!=='boolean'||!mapping||typeof mapping!=='object')throw fail();
 const value={format:'roofus-bulk-mapping-preset-v1',kind,headers:[...headers],mapping:Object.fromEntries(fields.map(f=>[f.key,mapping[f.key]===''||mapping[f.key]===undefined?null:mapping[f.key]])),captureIds,sourceIdColumn:captureIds?sourceIdColumn:null};
 readBulkMappingPreset(value,kind,headers);
 const text=JSON.stringify(value,null,2)+'\n';if(new TextEncoder().encode(text).length>MAPPING_PRESET_MAX_BYTES)throw fail();return text;
}
